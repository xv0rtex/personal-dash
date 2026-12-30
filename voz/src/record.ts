// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Grabación de las llamadas: lo que dices tú (o la persona a la que llama en tu nombre) y lo
// que dice Claude, mezclado en un WAV mono. Se guarda en DATA_DIR/recordings al colgar y se
// escucha desde el dashboard (Ajustes › Consumo). Cuántos días se guardan (o si se graba) se
// elige en Ajustes › Llamadas; sin elegir, RECORDINGS_DAYS del .env (30 por defecto).
//
// La voz de Claude se coloca donde suena de verdad: los trozos llegan más rápido que el
// tiempo real y quien escucha los reproduce seguidos, así que cada uno va detrás del anterior.
// Si le interrumpes, lo que quedaba por sonar se quita (no se llegó a oír).
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { config } from './config.js';
import { recordDays } from './settings.js';

export const recordingsDir = () => join(config.dataDir, 'recordings');
/** Nombre de fichero de una llamada (su ref de consumo: call:123, agente:abc…) */
export const fileBase = (ref: string) => ref.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);

/** Más de esto no se graba (las llamadas tienen su propio límite, esto es por si acaso) */
const MAX_SECONDS = 2 * 3600;

type Seg = { at: number; pcm: Int16Array };

/** PCM de 16 bits little-endian a muestras (copiando: el Buffer puede no estar alineado) */
export function toI16(buf: Buffer): Int16Array {
	const out = new Int16Array(buf.length >> 1);
	for (let i = 0; i < out.length; i++) out[i] = buf.readInt16LE(i * 2);
	return out;
}

/** Cambio de frecuencia con interpolación lineal (para voz va de sobra) */
function resample(pcm: Int16Array, from: number, to: number): Int16Array {
	if (from === to) return pcm;
	const n = Math.floor((pcm.length * to) / from);
	const out = new Int16Array(n);
	const step = from / to;
	for (let i = 0; i < n; i++) {
		const x = i * step;
		const j = Math.floor(x);
		const f = x - j;
		const a = pcm[j] ?? 0;
		const b = pcm[j + 1] ?? a;
		out[i] = Math.round(a + (b - a) * f);
	}
	return out;
}

export class Recorder {
	readonly on: boolean;
	private t0 = Date.now();
	private user: Seg[] = [];
	private claude: Seg[] = [];
	private claudeEnd = 0; // en muestras: cuándo acaba lo que Claude tiene en cola
	private streamStart = -1;
	private stream: Int16Array[] = [];
	private streamLen = 0;
	private total = 0;
	private saved = false;

	constructor(readonly rate: number) {
		this.on = recordDays() !== 0;
	}

	private now() {
		return Math.round(((Date.now() - this.t0) * this.rate) / 1000);
	}

	private room(n: number) {
		if (!this.on || this.saved || this.total + n > MAX_SECONDS * this.rate) return false;
		this.total += n;
		return true;
	}

	/** Una frase tuya que acaba de terminar (la web solo manda lo que detecta como voz) */
	utterance(pcm: Int16Array, rate: number) {
		const s = resample(pcm, rate, this.rate);
		if (!s.length || !this.room(s.length)) return;
		this.user.push({ at: Math.max(0, this.now() - s.length), pcm: s });
	}

	/** El audio continuo de la línea (teléfono): cada trozo va detrás del anterior */
	inbound(pcm: Int16Array, rate: number) {
		const s = resample(pcm, rate, this.rate);
		if (!s.length || !this.room(s.length)) return;
		if (this.streamStart < 0) this.streamStart = this.now();
		this.stream.push(s);
		this.streamLen += s.length;
	}

	/** Un trozo de la voz de Claude que se manda a quien escucha */
	voice(pcm: Int16Array, rate: number) {
		const s = resample(pcm, rate, this.rate);
		if (!s.length || !this.room(s.length)) return;
		const at = Math.max(this.now(), this.claudeEnd);
		this.claude.push({ at, pcm: s });
		this.claudeEnd = at + s.length;
	}

	/** Le has cortado: lo que quedaba por sonar no se oyó */
	cut() {
		if (!this.on) return;
		const now = this.now();
		this.claude = this.claude
			.filter((c) => c.at < now)
			.map((c) => (c.at + c.pcm.length > now ? { at: c.at, pcm: c.pcm.subarray(0, now - c.at) } : c));
		this.claudeEnd = Math.min(this.claudeEnd, now);
	}

	/** Al colgar: mezcla y guarda. Devuelve el fichero o null si no había nada. */
	save(ref: string, meta: Record<string, unknown> = {}): string | null {
		if (!this.on || this.saved) return null;
		// Al colgar deja de sonar lo que Claude tuviera en cola
		this.cut();
		this.saved = true;
		const segs = [...this.user, ...this.claude];
		if (this.stream.length) {
			const all = new Int16Array(this.streamLen);
			let o = 0;
			for (const s of this.stream) {
				all.set(s, o);
				o += s.length;
			}
			segs.push({ at: this.streamStart, pcm: all });
		}
		const len = segs.reduce((m, s) => Math.max(m, s.at + s.pcm.length), 0);
		// Menos de un segundo con algo: no merece fichero
		if (len < this.rate) return null;
		const mix = new Int32Array(len);
		for (const s of segs) for (let i = 0; i < s.pcm.length; i++) mix[s.at + i] += s.pcm[i];
		const wav = Buffer.alloc(44 + len * 2);
		wav.write('RIFF', 0);
		wav.writeUInt32LE(36 + len * 2, 4);
		wav.write('WAVE', 8);
		wav.write('fmt ', 12);
		wav.writeUInt32LE(16, 16);
		wav.writeUInt16LE(1, 20); // PCM
		wav.writeUInt16LE(1, 22); // mono
		wav.writeUInt32LE(this.rate, 24);
		wav.writeUInt32LE(this.rate * 2, 28);
		wav.writeUInt16LE(2, 32);
		wav.writeUInt16LE(16, 34);
		wav.write('data', 36);
		wav.writeUInt32LE(len * 2, 40);
		for (let i = 0; i < len; i++) wav.writeInt16LE(Math.max(-32768, Math.min(32767, mix[i])), 44 + i * 2);
		try {
			mkdirSync(recordingsDir(), { recursive: true });
			const base = fileBase(ref);
			writeFileSync(join(recordingsDir(), `${base}.wav`), wav);
			writeFileSync(join(recordingsDir(), `${base}.json`), JSON.stringify({ ref, at: this.t0, seconds: Math.round((len / this.rate) * 10) / 10, ...meta }));
			console.log(`[grabación] ${base}.wav (${Math.round(len / this.rate)} s, ${(wav.length / 1e6).toFixed(1)} MB)`);
			return base;
		} catch (e) {
			console.error('[grabación] no he podido guardarla:', e instanceof Error ? e.message : e);
			return null;
		} finally {
			this.user = [];
			this.claude = [];
			this.stream = [];
		}
	}
}

export type RecordingInfo = { ref: string; file: string; at: number; seconds: number; bytes: number; via?: string };

export function listRecordings(): RecordingInfo[] {
	const dir = recordingsDir();
	if (!existsSync(dir)) return [];
	const out: RecordingInfo[] = [];
	for (const f of readdirSync(dir)) {
		if (!f.endsWith('.json')) continue;
		const base = f.slice(0, -5);
		try {
			const meta = JSON.parse(readFileSync(join(dir, f), 'utf8')) as { ref: string; at: number; seconds: number; via?: string };
			const st = statSync(join(dir, `${base}.wav`));
			out.push({ ref: meta.ref, file: base, at: meta.at, seconds: meta.seconds, bytes: st.size, via: meta.via });
		} catch {
			/* sin el .wav o meta rota */
		}
	}
	return out.sort((a, b) => b.at - a.at);
}

/** Ruta del .wav de una grabación (o null si no existe) */
export function recordingPath(file: string): string | null {
	if (!/^[a-zA-Z0-9_-]{1,120}$/.test(file)) return null;
	const p = join(recordingsDir(), `${file}.wav`);
	return existsSync(p) ? p : null;
}

export function deleteRecording(file: string): boolean {
	const p = recordingPath(file);
	if (!p) return false;
	unlinkSync(p);
	try {
		unlinkSync(join(recordingsDir(), `${file}.json`));
	} catch {
		/* ya no estaba */
	}
	return true;
}

/** Borra las que pasen de los días elegidos (0 = no se graba, pero lo que hay se queda; -1 = siempre) */
export function pruneRecordings() {
	const days = recordDays();
	if (days <= 0) return;
	const limit = Date.now() - days * 86_400_000;
	let n = 0;
	for (const r of listRecordings()) {
		if (r.at < limit && deleteRecording(r.file)) n++;
	}
	if (n) console.log(`[grabación] borradas ${n} de hace más de ${days} días`);
}
