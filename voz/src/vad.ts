// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Detección de voz en el servidor (para el teléfono, donde no hay navegador que lo haga).
// Es la misma lógica que la pantalla de llamada:
// - El ruido de fondo es el nivel mínimo de los últimos 2 s (en las pausas entre palabras
//   también baja), así se adapta si sube el ruido (un ventilador, la tele) y no se queda
//   «escuchando» para siempre.
// - Empieza una frase con voz un rato seguido, la confirma cuando lleva 300 ms de voz
//   (para no cortar a Claude por una tos o un golpe; con Claude callado bastan 140 ms, que un
//   «sí» es muy corto) y la termina cuando casi todo el último tramo (650 ms) es silencio.
// - Silencio es lo que queda por debajo del ruido + 8 dB Y 16 dB por debajo de cómo hablas:
//   así, si el ruido sube al callarte (control de ganancia, la tele), no se queda escuchando.
const FRAME_MS = 20;
const HISTORY = 100; // 2 s de niveles
const CONFIRM = 15; // tramas con voz para confirmar que hablas (300 ms)
const CONFIRM_QUIET = 7; // si Claude no estaba sonando
const END_SILENCE_MS = 650;
const MAX_UTTERANCE_MS = 25_000;

export type VadEvents = {
	/** Parece que habla (aún puede ser ruido). playing: estaba sonando Claude. */
	begin(playing: boolean): void;
	/** Ya seguro que habla: si Claude estaba sonando, hay que cortarle. */
	confirm(playing: boolean): void;
	/** Frase terminada (PCM 16 bits) o null si era ruido. voicedMs: cuánto había con voz. */
	end(pcm: Buffer | null, voicedMs?: number): void;
	/** Audio de la frase en curso según llega (para transcribir mientras hablas) */
	audio?(pcm: Buffer): void;
};

export function levelDb(pcm: Int16Array): number {
	let sum = 0;
	for (let i = 0; i < pcm.length; i++) {
		const s = pcm[i] / 0x8000;
		sum += s * s;
	}
	const rms = Math.sqrt(sum / (pcm.length || 1));
	return rms > 0 ? 20 * Math.log10(rms) : -100;
}

/** Ruido de fondo por estadística de mínimos, compartido con la pantalla de llamada. */
export class NoiseFloor {
	value = -60;
	private hist: number[] = [];
	private warm = 0;

	/** Devuelve false mientras aún está aprendiendo (los primeros 300 ms). */
	push(db: number): boolean {
		this.hist.push(db);
		if (this.hist.length > HISTORY) this.hist.shift();
		if (this.warm < 15) {
			this.value = this.warm === 0 ? db : (this.value * this.warm + db) / (this.warm + 1);
			this.warm++;
			return false;
		}
		let min = Infinity;
		for (const v of this.hist) if (v < min) min = v;
		const target = Math.max(-80, Math.min(-25, min + 3));
		// Baja rápido (silencio de verdad) y sube despacio (ruido que aumenta)
		this.value += (target - this.value) * (target < this.value ? 0.2 : 0.05);
		return true;
	}
}

/** Cuándo has terminado de hablar (igual que en la pantalla de llamada). */
export class Endpoint {
	private speech = -100;
	private win: boolean[] = [];
	private strong: boolean[] = [];
	private lo = 0;
	private hi = -100;
	voiced = 0;
	frames = 0;

	start(level: number, voiced: number) {
		this.speech = level;
		this.win = [];
		this.strong = [];
		this.lo = 0;
		this.hi = -100;
		this.voiced = voiced;
		this.frames = 0;
	}

	/** Una trama más. Devuelve si tiene voz. */
	push(db: number, floor: number): boolean {
		this.frames++;
		// Tu nivel de voz: sube rápido (pero no de golpe por un ruido seco) y baja despacio
		if (db > this.speech) this.speech += (db - this.speech) * 0.3;
		else this.speech -= 0.01;
		this.speech = Math.max(this.speech, floor + 10);
		const v = db > Math.max(floor + 8, this.speech - 16);
		if (v) {
			this.voiced++;
			// Sin contar el arranque (un ruido que empieza también «sube»)
			if (this.frames > 15) {
				this.lo = Math.min(this.lo, db);
				this.hi = Math.max(this.hi, db);
			}
		}
		this.win.push(v);
		this.strong.push(db > this.speech - 9);
		if (this.win.length > 100) {
			this.win.shift();
			this.strong.shift();
		}
		return v;
	}

	/**
	 * Cuánto has hablado (ms). La voz sube y baja con cada sílaba; un ruido continuo (un
	 * ventilador que arranca) no: eso cuenta como 0, para no pedirte que repitas por un ruido.
	 */
	get voicedMs(): number {
		return this.hi - this.lo >= 10 ? this.voiced * FRAME_MS : 0;
	}

	/** Has terminado: en los últimos `ms` casi todo ha sido silencio (o ya llevas demasiado). */
	done(ms: number): boolean {
		if (this.frames * FRAME_MS >= MAX_UTTERANCE_MS) return true;
		const n = Math.round(ms / FRAME_MS);
		if (this.win.length < n) return false;
		let voiced = 0;
		let strong = 0;
		for (let i = this.win.length - n; i < this.win.length; i++) {
			if (this.win[i]) voiced++;
			if (this.strong[i]) strong++;
		}
		// Casi todo silencio, o algún golpe suelto pero nada que suene como tu voz
		return voiced <= Math.floor(n / 16) || (voiced <= Math.floor(n / 4) && strong === 0);
	}
}

export class Vad {
	private floor = new NoiseFloor();
	private inUtt = false;
	private confirmed = false;
	private playingAtStart = false;
	private run = 0;
	private runPeak = -100;
	private ep = new Endpoint();
	private preroll: Buffer[] = [];
	private chunks: Buffer[] = [];

	/** Silencio que da por terminada la frase (se puede cambiar al empezar la llamada) */
	endSilenceMs: number;

	/** endSilenceMs: silencio que da por terminada la frase (más largo en el modo por turnos) */
	constructor(
		private h: VadEvents,
		opts: { endSilenceMs?: number } = {}
	) {
		this.endSilenceMs = opts.endSilenceMs ?? END_SILENCE_MS;
	}

	/** Hay una frase en curso */
	get active() {
		return this.inUtt;
	}

	/** Termina ya la frase en curso (has pulsado # para enviarla). */
	finishNow() {
		if (this.inUtt) this.finish();
	}

	/** Una trama de 20 ms en PCM 16 bits. playing: Claude está sonando ahora mismo. */
	push(frame: Int16Array, playing: boolean) {
		const db = levelDb(frame);
		const buf = Buffer.from(frame.buffer, frame.byteOffset, frame.byteLength);
		if (!this.floor.push(db)) return;
		const floor = this.floor.value;
		// Con la voz de Claude sonando hace falta hablar más fuerte (y no saltar con el eco)
		const start = playing ? Math.max(floor + 18, -38) : Math.max(floor + 11, -52);

		if (!this.inUtt) {
			this.preroll.push(buf);
			if (this.preroll.length > 12) this.preroll.shift();
			if (db > start) {
				this.run++;
				this.runPeak = Math.max(this.runPeak, db);
			} else {
				this.run = 0;
				this.runPeak = -100;
			}
			if (this.run >= (playing ? 8 : 4)) {
				this.inUtt = true;
				this.confirmed = false;
				this.playingAtStart = playing;
				this.ep.start(this.runPeak, this.run);
				this.run = 0;
				this.runPeak = -100;
				this.chunks = this.preroll;
				this.preroll = [];
				this.h.begin(playing);
				if (this.h.audio) for (const c of this.chunks) this.h.audio(c);
			}
			return;
		}
		this.chunks.push(buf);
		this.h.audio?.(buf);
		this.ep.push(db, floor);
		if (!this.confirmed && this.ep.voiced >= (this.playingAtStart || playing ? CONFIRM : CONFIRM_QUIET)) {
			this.confirmed = true;
			this.h.confirm(playing);
		}
		if (this.ep.done(this.endSilenceMs)) this.finish();
	}

	/** Descarta lo que se estuviera oyendo (el pitido de una tecla, por ejemplo). */
	abort() {
		this.run = 0;
		if (!this.inUtt) return;
		this.chunks = [];
		this.inUtt = false;
		this.h.end(null);
	}

	private finish() {
		const chunks = this.chunks;
		this.chunks = [];
		this.inUtt = false;
		this.h.end(this.confirmed ? Buffer.concat(chunks) : null, this.ep.voicedMs);
	}
}
