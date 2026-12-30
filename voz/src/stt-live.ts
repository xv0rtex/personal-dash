// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Voz → texto MIENTRAS hablas (OpenAI Realtime, sesión solo de transcripción).
// El audio de cada frase se va mandando según llega; al terminar la frase solo falta
// «cerrarla» y el texto llega en unos cientos de ms, en vez de subir la frase entera y esperar.
//
// Si algo falla (no conecta, la clave no tiene acceso, tarda demasiado), finish() devuelve
// null y la llamada transcribe la frase como siempre: nunca se queda sin oírte.
import WebSocket from 'ws';
import { config } from './config.js';

const OUT_RATE = 24_000; // lo que pide OpenAI Realtime (PCM 16 bits mono)
const SEND_MS = 100; // trozos de 100 ms
const WAIT_MS = 1800; // si el texto no llega en este tiempo tras cerrar la frase, se transcribe aparte

// Nombres propios que la transcripción suele destrozar (los mismos que frase a frase)
const HINT =
	`Conversación en español de España${config.userName ? ` con ${config.userName}` : ''}. Puede mencionar: ${[config.vocabulary, 'Proxmox, Home Assistant, Google Calendar, Telegram, Claude, TARS, GitHub, Obsidian, openGym'].filter(Boolean).join(', ')}.`;

let disabledUntil = 0; // si falla al conectar, no se insiste en un rato (todas las llamadas)

type Waiter = { itemId: string | null; done: boolean; resolve: (t: string | null) => void; timer: NodeJS.Timeout };

export class LiveStt {
	private ws: WebSocket | null = null;
	private open = false;
	private dead = false;
	private outbox: string[] = [];
	private active = false;
	private waiters: Waiter[] = [];
	/** Frases que ya no espera nadie (tardaron y se transcribieron aparte): su texto, si llega, se tira */
	private stale = new Set<string>();
	/** Frases cerradas que OpenAI aún no ha confirmado, en orden (confirma en el mismo orden) */
	private commits: Waiter[] = [];
	// Remuestreo lineal hacia 24 kHz, con el estado entre trozos
	private rate = 0;
	private pos = 0;
	private last = 0;
	private pending: number[] = [];

	/** Si se intentó transcribir en directo en esta llamada (para las estadísticas) */
	readonly on: boolean;

	constructor(private label: string) {
		this.on = enabled();
		if (!this.on) {
			this.dead = true;
			return;
		}
		this.connect();
	}

	private connect() {
		const url = config.realtimeUrl;
		const ws = new WebSocket(url, { headers: { Authorization: `Bearer ${config.openaiKey}` }, handshakeTimeout: 5000 });
		this.ws = ws;
		ws.on('open', () => {
			this.open = true;
			ws.send(
				JSON.stringify({
					type: 'session.update',
					session: {
						type: 'transcription',
						audio: {
							input: {
								format: { type: 'audio/pcm', rate: OUT_RATE },
								transcription: { model: config.realtimeModel, language: 'es', prompt: HINT },
								turn_detection: null
							}
						}
					}
				})
			);
			for (const m of this.outbox.splice(0)) ws.send(m);
		});
		ws.on('message', (data) => this.onMessage(String(data)));
		ws.on('error', (e) => this.fail(`conexión: ${e.message}`));
		ws.on('close', (code) => {
			this.open = false;
			if (!this.dead && code !== 1000) this.fail(`cerrada (${code})`);
		});
	}

	private fail(why: string) {
		if (this.dead) return;
		this.dead = true;
		console.warn(`[oído en directo] ${this.label}: ${why}. Sigo transcribiendo cada frase al terminar.`);
		disabledUntil = Date.now() + 10 * 60_000;
		this.commits = [];
		for (const w of this.waiters.splice(0)) {
			clearTimeout(w.timer);
			w.resolve(null);
		}
		try {
			this.ws?.close();
		} catch {
			/* ya cerrada */
		}
	}

	private onMessage(raw: string) {
		let m: { type?: string; item_id?: string; transcript?: string; error?: { message?: string; code?: string } };
		try {
			m = JSON.parse(raw);
		} catch {
			return;
		}
		switch (m.type) {
			case 'error': {
				const msg = m.error?.message ?? 'error';
				// Un commit sin audio suficiente no es grave; lo demás (clave, modelo, formato) sí
				if (/buffer too small|empty/i.test(msg)) {
					// Es del commit que aún no tiene número (el último que se cerró)
					const w = this.commits.shift();
					if (w) this.settle(w, null);
					return;
				}
				return this.fail(msg);
			}
			case 'input_audio_buffer.committed': {
				const w = this.commits.shift();
				if (!w || !m.item_id) return;
				// Si esa frase ya se dio por perdida, su texto se tirará al llegar
				if (w.done) this.addStale(m.item_id);
				else w.itemId = m.item_id;
				return;
			}
			case 'conversation.item.input_audio_transcription.completed': {
				// Solo la frase de la que es: antes, un texto que llegaba tarde se le daba a la
				// SIGUIENTE frase, y Claude recibía otra vez lo de antes en vez de lo que acababas de decir
				if (m.item_id && this.stale.delete(m.item_id)) return;
				const w = this.waiters.find((x) => x.itemId === m.item_id);
				if (!w) return;
				// Vacío = no ha oído nada: que se transcriba aparte en vez de dar la frase por perdida
				this.settle(w, (m.transcript ?? '').trim() || null);
				return;
			}
			case 'conversation.item.input_audio_transcription.failed': {
				const w = this.waiters.find((x) => x.itemId === m.item_id);
				if (w) this.settle(w, null);
				return;
			}
		}
	}

	private addStale(id: string) {
		this.stale.add(id);
		if (this.stale.size > 20) this.stale.delete(this.stale.values().next().value!);
	}

	private settle(w: Waiter, t: string | null) {
		w.done = true;
		this.waiters = this.waiters.filter((x) => x !== w);
		clearTimeout(w.timer);
		w.resolve(t);
	}

	private send(m: Record<string, unknown>) {
		if (this.dead) return;
		const s = JSON.stringify(m);
		if (this.open && this.ws?.readyState === WebSocket.OPEN) this.ws.send(s);
		else this.outbox.push(s);
	}

	/** Empieza una frase (lo de antes se descarta). */
	begin() {
		if (this.dead) return;
		this.active = true;
		this.pos = 0;
		this.last = 0;
		this.pending = [];
		this.send({ type: 'input_audio_buffer.clear' });
	}

	/** Audio de la frase en curso: PCM 16 bits mono a `rate` Hz. */
	push(pcm: Buffer, rate: number) {
		if (this.dead || !this.active || pcm.length < 2) return;
		if (rate !== this.rate) {
			this.rate = rate;
			this.pos = 0;
		}
		const step = rate / OUT_RATE;
		const n = Math.floor(pcm.length / 2);
		const get = (i: number) => (i < 0 ? this.last : pcm.readInt16LE(i * 2));
		// Interpolación lineal entre la última muestra del trozo anterior y este
		while (this.pos < n - 1) {
			const i = Math.floor(this.pos);
			const f = this.pos - i;
			this.pending.push(Math.round(get(i) * (1 - f) + get(i + 1) * f));
			this.pos += step;
		}
		this.pos -= n;
		this.last = pcm.readInt16LE((n - 1) * 2);
		if (this.pending.length >= (OUT_RATE * SEND_MS) / 1000) this.flush();
	}

	private flush() {
		if (!this.pending.length) return;
		const out = Buffer.alloc(this.pending.length * 2);
		for (let i = 0; i < this.pending.length; i++) out.writeInt16LE(Math.max(-32768, Math.min(32767, this.pending[i])), i * 2);
		this.pending = [];
		this.send({ type: 'input_audio_buffer.append', audio: out.toString('base64') });
	}

	/** Fin de la frase: el texto, o null si no llega a tiempo (entonces se transcribe aparte). */
	finish(): Promise<string | null> {
		if (this.dead || !this.active) return Promise.resolve(null);
		this.active = false;
		this.flush();
		this.send({ type: 'input_audio_buffer.commit' });
		return new Promise((resolve) => {
			const w: Waiter = {
				itemId: null,
				done: false,
				resolve,
				timer: setTimeout(() => {
					this.waiters = this.waiters.filter((x) => x !== w);
					w.done = true;
					if (w.itemId) this.addStale(w.itemId);
					console.warn(`[oído en directo] ${this.label}: el texto no llegó en ${WAIT_MS} ms, transcribo la frase aparte`);
					resolve(null);
				}, WAIT_MS)
			};
			this.waiters.push(w);
			this.commits.push(w);
		});
	}

	/** Era ruido: se descarta lo mandado. */
	cancel() {
		if (this.dead || !this.active) return;
		this.active = false;
		this.pending = [];
		this.send({ type: 'input_audio_buffer.clear' });
	}

	close() {
		this.dead = true;
		this.commits = [];
		for (const w of this.waiters.splice(0)) {
			clearTimeout(w.timer);
			w.resolve(null);
		}
		try {
			this.ws?.close(1000);
		} catch {
			/* ya cerrada */
		}
	}
}

function enabled() {
	return config.sttLive && !!config.openaiKey && Date.now() > disabledUntil;
}
