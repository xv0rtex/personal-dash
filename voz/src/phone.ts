// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Llamada por teléfono: Twilio abre un WebSocket (Media Streams) y manda tu voz en
// μ-law a 8 kHz, en tramas de 20 ms. Aquí se detecta cuándo hablas, se le pasan las
// frases a la llamada y se devuelve la voz de Claude en el mismo formato.
import type { WebSocket } from 'ws';
import { Call, type Link } from './call.js';
import { verifyTicket } from './ticket.js';
import { Vad } from './vad.js';
import { agentById, outboundById, reportTwilioCost } from './outbound.js';
import { linearToUlaw } from './tts.js';
import { LiveStt } from './stt-live.js';
import { Recorder } from './record.js';
import { config } from './config.js';

const RATE = 8000;
const FRAME = 160; // 20 ms a 8 kHz (1 byte por muestra en μ-law)
const PIECE = 1600; // trozos de 200 ms hacia Twilio
/** Colchón al empezar a sonar: si Twilio se queda sin audio a mitad de palabra, se oye un chasquido */
const LEAD = RATE * 0.25;
const LEAD_WAIT_MS = 300;
const FADE = 40; // 5 ms de entrada suave tras un silencio

// G.711 μ-law → PCM 16 bits
const ULAW = (() => {
	const t = new Int16Array(256);
	for (let i = 0; i < 256; i++) {
		const u = ~i & 0xff;
		const sample = (((u & 0x0f) << 3) + 0x84) << ((u >> 4) & 0x07);
		t[i] = u & 0x80 ? 0x84 - sample : sample - 0x84;
	}
	return t;
})();

/**
 * Pitidos del modo por turnos, en μ-law a 8 kHz: tonos cortos con entrada y salida suaves.
 * Subiendo = te toca hablar; bajando = te he oído.
 */
function beep(parts: [hz: number, secs: number][]): Buffer {
	const out: number[] = [];
	for (const [hz, secs] of parts) {
		const n = Math.round(secs * RATE);
		const fade = Math.min(40, n / 4);
		for (let i = 0; i < n; i++) {
			const env = Math.min(1, i / fade, (n - 1 - i) / fade);
			out.push(linearToUlaw(hz ? Math.sin((2 * Math.PI * hz * i) / RATE) * 0.22 * 32767 * env : 0));
		}
	}
	return Buffer.from(out);
}
const BEEP_YOUR_TURN = beep([[0, 0.05], [880, 0.08], [0, 0.03], [1320, 0.1]]);
const BEEP_GOT_IT = beep([[1175, 0.06], [0, 0.03], [784, 0.08]]);
/** Rato que Claude tiene que estar libre (nada sonando ni pensando) para darte el turno */
const TURN_SETTLE_MS = 450;

type TwilioMsg = {
	event?: string;
	start?: { streamSid?: string; callSid?: string; customParameters?: Record<string, string> };
	media?: { track?: string; payload?: string };
	mark?: { name?: string };
	dtmf?: { track?: string; digit?: string };
	streamSid?: string;
};

export function phoneCall(ws: WebSocket) {
	let call: Call | null = null;
	let streamSid = '';
	let callSid = '';
	let activeTurn = -1;
	let thinking = false;
	let hangupAfter = false;
	// Lo que Twilio aún tiene por reproducir: marcas pendientes y una estimación de cuándo acaba
	const marks = new Set<string>();
	let gen = 0;
	let seq = 0;
	let playEnd = 0;
	let lastMedia = Date.now();
	let pending = Buffer.alloc(0);
	const timers: NodeJS.Timeout[] = [];
	// Audio retenido hasta tener colchón (solo cuando Twilio no tiene nada en cola)
	let held: Buffer[] = [];
	let heldBytes = 0;
	let heldTurn = -1;
	let heldTimer: NodeJS.Timeout | null = null;
	// Diagnóstico: veces que Twilio se ha quedado sin audio a mitad de una frase
	let starved = 0;
	let lastAudio = 0;
	// Grabación: la línea entera (lo que se oye al otro lado) y lo que se le manda a Twilio
	const rec = new Recorder(RATE);

	const report = () => {
		if (starved) console.log(`[teléfono] Twilio se quedó sin audio ${starved} ${starved === 1 ? 'vez' : 'veces'} a mitad de frase`);
		starved = 0;
	};
	const send = (m: Record<string, unknown>) => {
		if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(m));
	};
	const playing = () => marks.size > 0 && Date.now() < playEnd + 3000;
	const close = () => {
		for (const t of timers) clearInterval(t);
		if (heldTimer) clearTimeout(heldTimer);
		report();
		// Al cerrar el stream, Twilio sigue con lo que hay después de <Connect> (nada): cuelga
		setTimeout(() => ws.close(1000, 'fin'), 200);
	};

	/** Para la voz de Claude en seco (le has interrumpido). */
	const clear = () => {
		send({ event: 'clear', streamSid });
		rec.cut();
		gen++;
		marks.clear();
		playEnd = 0;
		dropHeld();
	};

	const dropHeld = () => {
		if (heldTimer) clearTimeout(heldTimer);
		heldTimer = null;
		held = [];
		heldBytes = 0;
	};

	const push = (chunk: Buffer) => {
		for (let o = 0; o < chunk.length; o += PIECE) {
			const piece = chunk.subarray(o, o + PIECE);
			send({ event: 'media', streamSid, media: { payload: piece.toString('base64') } });
			if (rec.on) rec.voice(Int16Array.from(piece, (b) => ULAW[b]), RATE);
			const name = `${gen}.${seq++}`;
			marks.add(name);
			send({ event: 'mark', streamSid, mark: { name } });
			playEnd = Math.max(Date.now(), playEnd) + (piece.length / RATE) * 1000;
		}
	};

	/** Suelta lo retenido, con una entrada suave para que no haya chasquido al arrancar. */
	const flushHeld = () => {
		const turn = heldTurn;
		const all = held.length === 1 ? held[0] : Buffer.concat(held);
		dropHeld();
		if (turn !== activeTurn || !all.length) return;
		const out = Buffer.from(all);
		for (let i = 0; i < Math.min(FADE, out.length); i++) out[i] = linearToUlaw((ULAW[out[i]] * i) / FADE);
		push(out);
	};

	const link: Link = {
		voiceFormat: 'ulaw_8000',
		via: 'teléfono',
		event: (m) => {
			switch (m.type) {
				case 'turn':
					activeTurn = Number(m.id);
					break;
				case 'state':
					thinking = m.state === 'thinking';
					break;
				case 'assistant_done':
					if (m.hangup && m.turn === activeTurn) hangupAfter = true;
					break;
				case 'error':
					console.warn('[teléfono]', m.message);
					break;
			}
		},
		audio: (turn, chunk, first) => {
			if (turn !== activeTurn || !streamSid) return;
			const now = Date.now();
			// Se quedó sin audio a mitad de algo que seguía llegando (no entre respuestas)
			// (al empezar una frase nueva es normal: es lo que tarda la voz en generarla)
			if (!first && !held.length && playEnd > 0 && now > playEnd + 20 && now - lastAudio < 1500) starved++;
			lastAudio = now;
			// Twilio no tiene nada en cola: junta un poco antes de empezar a sonar
			if (held.length || now >= playEnd - 40) {
				if (!held.length) {
					heldTurn = turn;
					heldTimer = setTimeout(flushHeld, LEAD_WAIT_MS);
				}
				held.push(chunk);
				heldBytes += chunk.length;
				if (heldBytes >= LEAD) flushHeld();
				return;
			}
			push(chunk);
		},
		close
	};

	// «Retención»: mientras parece que hablas, Claude no empieza frases nuevas. Si en 600 ms no
	// se confirma que es voz (ruido de fondo, un bar, la tele), se suelta para no quedarse parado.
	let holding = false;
	let live: LiveStt | null = null;
	let holdTimer: NodeJS.Timeout | null = null;
	const hold = () => {
		if (holding || !call) return;
		holding = true;
		call.listening();
	};
	const unhold = () => {
		if (holdTimer) clearTimeout(holdTimer);
		holdTimer = null;
		if (!holding) return;
		holding = false;
		call?.cancelUtterance();
	};
	// ---- Modo por turnos (como un walkie) -------------------------------------------
	// Solo se te escucha en tu turno: suena un pitido, hablas, y al callarte (o pulsar #)
	// otro pitido y contesta Claude, sin escucharte mientras habla. * le corta.
	let turns = false;
	let turnOpen = false;
	let freeSince = 0;
	const turnTick = () => {
		if (!turns || !call || call.ended) return;
		if (turnOpen) {
			// Claude ha empezado a decir algo (un aviso, el cambio de modelo…) y no estabas hablando
			if (!call.free && !vad.active) turnOpen = false;
			return;
		}
		if (!call.free || playing() || held.length) {
			freeSince = 0;
			return;
		}
		if (!freeSince) freeSince = Date.now();
		if (Date.now() - freeSince < TURN_SETTLE_MS) return;
		freeSince = 0;
		turnOpen = true;
		push(BEEP_YOUR_TURN);
	};
	/** Cortar a Claude a mano (en el modo por turnos no se le interrumpe hablando). */
	const cutClaude = () => {
		if (!call || (call.free && !playing())) return;
		clear();
		activeTurn = -1;
		hangupAfter = false;
		call.interrupt();
	};

	const vad = new Vad({
		// Parece que hablas: Claude espera un momento a saber si era ruido
		begin: () => {
			live?.begin();
			hold();
			if (holdTimer) clearTimeout(holdTimer);
			holdTimer = setTimeout(() => {
				holdTimer = null;
				unhold();
			}, 600);
		},
		// Seguro que hablas: se retiene hasta que acabes y, si Claude estaba sonando, se calla
		confirm: () => {
			if (holdTimer) clearTimeout(holdTimer);
			holdTimer = null;
			hold();
			// Por turnos no se le corta hablando (lo que suena es, como mucho, el pitido)
			if (turns || !playing()) return;
			clear();
			activeTurn = -1;
			hangupAfter = false;
			call?.interrupt();
		},
		end: (pcm, voicedMs) => {
			if (holdTimer) clearTimeout(holdTimer);
			holdTimer = null;
			if (!call) return;
			if (pcm) {
				thinking = true;
				// La frase la suelta la llamada al procesarla: si no se estaba reteniendo, se retiene ahora
				if (!holding) call.listening();
				holding = false;
				const taken = call.utterance(pcm, RATE, live?.on ? live.finish() : null, voicedMs);
				if (turns && taken) {
					// Te he oído: se cierra tu turno hasta que Claude acabe de contestar
					turnOpen = false;
					push(BEEP_GOT_IT);
				}
			} else {
				live?.cancel();
				unhold();
			}
		},
		audio: (pcm) => live?.push(pcm, RATE)
	});

	const onMedia = (payload: string) => {
		lastMedia = Date.now();
		pending = pending.length ? Buffer.concat([pending, Buffer.from(payload, 'base64')]) : Buffer.from(payload, 'base64');
		while (pending.length >= FRAME) {
			const frame = new Int16Array(FRAME);
			for (let i = 0; i < FRAME; i++) frame[i] = ULAW[pending[i]];
			pending = pending.subarray(FRAME);
			if (rec.on) rec.inbound(frame, RATE);
			if (!turns) vad.push(frame, playing());
			// Por turnos solo se escucha en el tuyo (el pitido, si aún suena, no cuenta como Claude)
			else if (turnOpen) vad.push(frame, false);
		}
	};

	ws.on('message', (data, isBinary) => {
		if (isBinary) return;
		let m: TwilioMsg;
		try {
			m = JSON.parse(String(data));
		} catch {
			return;
		}
		switch (m.event) {
			case 'start': {
				if (call) return;
				// El billete lo pusimos nosotros en el TwiML: sin él, el stream no viene de una llamada aceptada
				if (!verifyTicket(m.start?.customParameters?.ticket ?? null)) {
					console.warn('[teléfono] stream rechazado: billete no válido');
					ws.close(1008, 'billete');
					return;
				}
				streamSid = m.start?.streamSid ?? m.streamSid ?? '';
				callSid = m.start?.callSid ?? '';
				// Si es una llamada que has descolgado tú, Claude empieza diciendo por qué te llama
				const out = outboundById(m.start?.customParameters?.outbound ?? null);
				// Llamada en tu nombre a otra persona: Claude con su guion y sin tus herramientas
				const agent = agentById(m.start?.customParameters?.agent ?? null);
				call = new Call(link, agent);
				// En las llamadas en tu nombre (a un negocio, a alguien) nada de pitidos: conversación normal
				turns = config.voiceTurns && !agent;
				if (turns) {
					vad.endSilenceMs = config.turnEndSilenceMs;
					timers.push(setInterval(turnTick, 100));
				}
				live = new LiveStt(agent ? 'llamada en tu nombre' : 'teléfono');
				call.start(out ? { reason: out.reason, kind: out.kind, prep: out.prep ?? null } : undefined).catch((e) => {
					console.error('[teléfono]', e);
					call?.end('no se pudo empezar');
				});
				// Twilio manda audio cada 20 ms: si deja de llegar, la llamada está muerta
				timers.push(
					setInterval(() => {
						if (Date.now() - lastMedia > 15_000) call?.end('sin audio del teléfono');
					}, 5000)
				);
				// Colgar cuando termine de sonar la despedida
				timers.push(
					setInterval(() => {
						if (hangupAfter && !playing()) {
							hangupAfter = false;
							call?.end('colgada');
						}
					}, 200)
				);
				return;
			}
			case 'media':
				if (call && !call.ended && m.media?.payload && (!m.media.track || m.media.track === 'inbound')) onMedia(m.media.payload);
				return;
			case 'mark':
				if (m.mark?.name) marks.delete(m.mark.name);
				return;
			case 'dtmf': {
				const digit = m.dtmf?.digit ?? '';
				// # = ya he terminado de hablar (envía la frase sin esperar al silencio)
				if (digit === '#') {
					if (vad.active) vad.finishNow();
					return;
				}
				// Las demás teclas: su pitido no es una frase
				vad.abort();
				// * = cállate (para cortarle en el modo por turnos, o cuando quieras)
				if (digit === '*') return cutClaude();
				// 1/2/3 cambian el modelo de Claude; 9, organizar los próximos días
				if (digit) call?.pressKey(digit);
				return;
			}
			case 'stop':
				call?.end('colgada', false);
				for (const t of timers) clearInterval(t);
				return;
		}
	});

	// Si en 10 s no llega un «start» válido, fuera
	const noStart = setTimeout(() => {
		if (!call) ws.close(1008, 'sin start');
	}, 10_000);
	ws.on('close', () => {
		clearTimeout(noStart);
		live?.close();
		if (heldTimer) clearTimeout(heldTimer);
		report();
		// Lo que ha costado en Twilio (lo apunta el dashboard junto al resto de la llamada)
		if (call && callSid) reportTwilioCost(callSid, call.usageSource, call.usageRef);
		if (call) rec.save(call.usageRef, { via: call.isAgent ? 'en tu nombre' : 'teléfono' });
		for (const t of timers) clearInterval(t);
		call?.end('colgada', false);
	});
	ws.on('error', (e) => {
		console.error('[teléfono] error de WebSocket:', e.message);
		call?.end('error de conexión', false);
	});
}
