// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Motor de la llamada en el navegador: micro → detección de voz → servidor de voz,
// y la respuesta en audio (PCM 24 kHz) de vuelta, con interrupciones.
import { api } from './api.ts';

export type CallState = 'idle' | 'ringing' | 'listening' | 'hearing' | 'thinking' | 'speaking' | 'ended';
export type Voice = { id: string; name: string; spanish: boolean };
export type Caption = { role: 'user' | 'assistant'; text: string; turn?: number; raw?: string };

// La marca para colgar puede llegar partida en varios trozos: se quita del texto entero
const clean = (raw: string) => raw.replace(/\s*\[COLGAR\]/gi, '').replace(/\s*\[C?O?L?G?A?R?$/i, '');

type Handlers = {
	state: (s: CallState, detail?: string) => void;
	captions: (c: Caption[]) => void;
	voices: (v: Voice[], current: string) => void;
	metrics: (m: { stt: number | null; text: number | null; audio: number | null }) => void;
	error: (msg: string) => void;
	ended: (reason: string) => void;
	level: (mic: number, out: number) => void;
	/** Modelo de Claude con el que contesta (Haiku, Sonnet, Opus) */
	model?: (name: string) => void;
	/** Si la llamada va por turnos (pitidos) */
	turns?: (on: boolean) => void;
};

const FRAME_MS = 20;
const CONFIRM = 15; // tramas con voz (300 ms) para cortar a Claude si está hablando
/** Con Claude callado basta menos: un «sí» o un «vale» duran 150-250 ms */
const CONFIRM_QUIET = 7;
const END_SILENCE_MS = 650;
/** Por turnos (como el teléfono): silencio que da por terminada tu frase */
const TURN_END_SILENCE_MS = 1300;
/** Rato que Claude tiene que estar libre para darte el turno */
const TURN_SETTLE_MS = 450;
const MAX_UTTERANCE_MS = 25_000;
const DUCK = 0.2; // volumen de Claude mientras parece que hablas
const PING_MS = 10_000;
const DEAD_MS = 30_000; // sin noticias del servidor = conexión perdida

/**
 * Ruido de fondo por estadística de mínimos: el nivel más bajo de los últimos 2 s (en las
 * pausas entre palabras también baja). Se adapta si sube el ruido (ventilador, tele), así
 * que no se queda «escuchando» para siempre. Igual que en el servidor de voz (teléfono).
 */
class NoiseFloor {
	value = -60;
	private hist: number[] = [];
	private warm = 0;

	push(db: number): boolean {
		this.hist.push(db);
		if (this.hist.length > 100) this.hist.shift();
		if (this.warm < 15) {
			this.value = this.warm === 0 ? db : (this.value * this.warm + db) / (this.warm + 1);
			this.warm++;
			return false;
		}
		let min = Infinity;
		for (const v of this.hist) if (v < min) min = v;
		const target = Math.max(-80, Math.min(-25, min + 3));
		this.value += (target - this.value) * (target < this.value ? 0.2 : 0.05);
		return true;
	}
}

/**
 * Cuándo has terminado de hablar. Antes bastaba con 650 ms seguidos por debajo del ruido + 8 dB,
 * pero con el control de ganancia del móvil (sube el micro en cuanto callas) o un ruido que
 * sube, el silencio nunca llegaba a «parecer» silencio y se quedaba escuchando hasta 25 s.
 * Ahora también cuenta tu voz: es silencio lo que queda 16 dB por debajo de cómo hablas, y
 * un golpe suelto no reinicia la cuenta (basta con que casi todo el último tramo sea silencio).
 */
class Endpoint {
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

	/** Una trama más. Devuelve si esta trama tiene voz. */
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

export class VoiceCall {
	private ctx: AudioContext | null = null;
	private stream: MediaStream | null = null;
	private node: AudioWorkletNode | null = null;
	private ws: WebSocket | null = null;
	private out: GainNode | null = null;
	private analyser: AnalyserNode | null = null;
	/** Reproductor continuo (AudioWorklet): la voz de Claude como un chorro, sin clics */
	private player: AudioWorkletNode | null = null;
	private play = { playing: false, buffered: 0 };
	/** Subtítulos: texto de cada respuesta y respuestas que ya han empezado a sonar */
	private rawText = new Map<number, string>();
	private heard = new Set<number>();
	private captionTimer: ReturnType<typeof setTimeout> | null = null;
	private pushedAt = 0;
	private activeTurn = 0;
	private serverState: CallState = 'ringing';
	private tool = '';
	private lastState = '';
	private raf = 0;
	private wake: WakeLockSentinel | null = null;
	private ring: { osc: OscillatorNode; gain: GainNode; timer: ReturnType<typeof setInterval> } | null = null;
	private captions: Caption[] = [];
	private hangupAfterAudio = false;
	private ended = false;
	muted = false;

	// Detección de voz
	private noise = new NoiseFloor();
	private inUtt = false;
	private confirmed = false;
	private lastMsg = 0;
	private pinger: ReturnType<typeof setInterval> | null = null;
	private run = 0;
	private runPeak = -100;
	private ep = new Endpoint();
	/** Claude estaba sonando cuando empezaste (para saber cuánta voz hace falta para cortarle) */
	private uttPlaying = false;
	private preroll: Int16Array[] = [];
	private batch: Int16Array[] = [];
	private micDb = -100;
	// Por turnos: solo se te escucha en el tuyo (pitido → hablas → pitido → Claude contesta)
	private turns = false;
	private turnOpen = false;
	private serverFree = false;
	private freeSince = 0;

	constructor(private h: Handlers) {}

	async start() {
		// Todo esto tiene que arrancar dentro del toque en «Llamar» (iOS)
		this.ctx = new AudioContext({ latencyHint: 'interactive' });
		await this.ctx.resume();
		// iOS suspende el audio si llega una notificación, cambias de salida, etc.: se reanuda solo
		this.ctx.onstatechange = () => this.wakeAudio();
		document.addEventListener('visibilitychange', this.wakeAudio);
		this.h.state('ringing');
		this.startRing();
		try {
			this.stream = await navigator.mediaDevices.getUserMedia({
				audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 }
			});
		} catch {
			this.fail('Sin permiso para usar el micrófono');
			return;
		}
		await this.ctx.audioWorklet.addModule('/voice-capture.js');
		const src = this.ctx.createMediaStreamSource(this.stream);
		this.node = new AudioWorkletNode(this.ctx, 'voice-capture');
		const sink = this.ctx.createGain();
		sink.gain.value = 0;
		src.connect(this.node).connect(sink).connect(this.ctx.destination);
		this.node.port.onmessage = (e) => this.onFrame(new Int16Array(e.data.pcm), e.data.db);

		this.out = this.ctx.createGain();
		this.analyser = this.ctx.createAnalyser();
		this.analyser.fftSize = 512;
		this.out.connect(this.analyser).connect(this.ctx.destination);
		await this.ctx.audioWorklet.addModule('/voice-playback.js');
		this.player = new AudioWorkletNode(this.ctx, 'voice-playback', { numberOfInputs: 0, outputChannelCount: [1] });
		this.player.port.onmessage = (e) => (this.play = e.data);
		this.player.connect(this.out);

		let ticket: { url: string; ticket: string };
		try {
			ticket = await api<{ url: string; ticket: string }>('/api/voice/ticket', { body: {} });
		} catch (e) {
			this.fail(e instanceof Error ? e.message : String(e));
			return;
		}
		const ws = new WebSocket(`${ticket.url}?ticket=${encodeURIComponent(ticket.ticket)}`);
		ws.binaryType = 'arraybuffer';
		this.ws = ws;
		ws.onopen = () => {
			ws.send(JSON.stringify({ type: 'start' }));
			this.lastMsg = Date.now();
			// Latido: mantiene viva la conexión y detecta si se ha muerto sin avisar
			this.pinger = setInterval(() => {
				this.send({ type: 'ping' });
				if (Date.now() - this.lastMsg > DEAD_MS) this.finish('se ha perdido la conexión con el servidor de voz');
			}, PING_MS);
		};
		ws.onmessage = (e) => {
			this.lastMsg = Date.now();
			if (typeof e.data === 'string') this.onMessage(JSON.parse(e.data));
			else this.onAudio(e.data as ArrayBuffer);
		};
		let ready = false;
		ws.addEventListener('message', (e) => {
			if (typeof e.data === 'string' && e.data.includes('"ready"')) ready = true;
		});
		ws.onclose = async (e) => {
			if (this.ended) return;
			if (e.code === 1000) return this.finish('fin de la llamada');
			if (!ready) {
				// No llegó ni a conectar: preguntamos al dashboard qué falla
				const why = await api<{ ok: boolean; problems: string[] }>('/api/voice/check').catch(() => null);
				if (why && !why.ok && why.problems.length) return this.fail(why.problems[0]);
				return this.fail('No se pudo abrir la llamada. Si usas Cloudflare, comprueba que los WebSockets están activados (Network › WebSockets).');
			}
			this.finish('se ha perdido la conexión con el servidor de voz');
		};
		ws.onerror = () => {};

		try {
			this.wake = await navigator.wakeLock?.request('screen');
		} catch {
			/* sin wake lock */
		}
		const loop = () => {
			this.raf = requestAnimationFrame(loop);
			this.tick();
		};
		this.raf = requestAnimationFrame(loop);
	}

	hangup() {
		if (this.ended) return;
		this.send({ type: 'hangup' });
		this.finish('has colgado');
	}

	setMuted(m: boolean) {
		this.muted = m;
		if (m && this.inUtt) this.endUtterance(true);
	}

	/** Las teclas del teléfono: 1 Haiku, 2 Sonnet, 3 Opus y 9 para organizar los próximos días. */
	pressKey(digit: '1' | '2' | '3' | '9') {
		this.send({ type: 'key', digit });
	}

	/** Escribir en vez de hablar (por si hay mucho ruido). */
	say(text: string) {
		if (!text.trim()) return;
		if (this.speakingNow()) this.bargeIn();
		this.pushCaption({ role: 'user', text });
		this.send({ type: 'text', text });
	}

	// ---- Mensajes del servidor -----------------------------------------------------

	private onMessage(m: any) {
		switch (m.type) {
			case 'voices':
				this.h.voices(m.voices, '');
				break;
			case 'ready':
				this.turns = !!m.turns;
				this.h.turns?.(this.turns);
				this.h.voices([], m.voice);
				if (m.model) this.h.model?.(m.model);
				break;
			case 'model':
				this.h.model?.(m.name);
				break;
			case 'turn':
				// Respuesta nueva: lo que quede de la anterior ya no vale
				if (m.id !== this.activeTurn) this.stopPlayback();
				this.activeTurn = m.id;
				this.tool = '';
				break;
			case 'free':
				this.serverFree = !!m.free;
				break;
			case 'state':
				this.serverState = m.state;
				if (m.state === 'listening') this.tool = '';
				break;
			case 'user':
				this.pushCaption({ role: 'user', text: m.text });
				break;
			case 'assistant_delta': {
				if (m.turn !== this.activeTurn) break;
				// El texto llega antes que la voz: se guarda y se enseña cuando empieza a sonar
				this.rawText.set(m.turn, (this.rawText.get(m.turn) ?? '') + String(m.text));
				if (this.heard.has(m.turn)) this.showCaption(m.turn);
				else if (!this.captionTimer) this.captionTimer = setTimeout(() => this.showCaption(m.turn), 2500);
				break;
			}
			case 'tool':
				this.tool = m.label;
				break;
			case 'assistant_done':
				if (m.hangup) this.hangupAfterAudio = true;
				// Por si no llegó a sonar (falló la voz): que al menos se lea
				if (!this.heard.has(m.turn) && this.rawText.has(m.turn)) setTimeout(() => this.showCaption(m.turn), 1500);
				break;
			case 'metrics':
				this.h.metrics(m);
				break;
			case 'error':
				this.h.error(m.message);
				break;
			case 'ended':
				this.finish(m.reason);
				break;
		}
	}

	private onAudio(buf: ArrayBuffer) {
		if (!this.player || buf.byteLength < 6) return;
		const id = new DataView(buf).getUint32(0, true);
		if (id !== this.activeTurn) return; // de una respuesta interrumpida
		this.stopRing();
		if (!this.heard.has(id)) {
			this.heard.add(id);
			// El subtítulo sale cuando empieza a sonar (con el colchón del reproductor)
			setTimeout(() => this.showCaption(id), 120);
		}
		const pcm = buf.slice(4, 4 + ((buf.byteLength - 4) & ~1));
		this.player.port.postMessage({ type: 'push', pcm }, [pcm]);
		this.pushedAt = performance.now();
	}

	// ---- Micro y detección de voz ---------------------------------------------------

	private showCaption(turn: number) {
		if (this.captionTimer) {
			clearTimeout(this.captionTimer);
			this.captionTimer = null;
		}
		const raw = this.rawText.get(turn);
		if (!raw || turn !== this.activeTurn) return;
		const last = this.captions.at(-1);
		if (last?.role === 'assistant' && last.turn === turn) {
			last.raw = raw;
			last.text = clean(raw);
		} else this.captions.push({ role: 'assistant', raw: raw.trimStart(), text: clean(raw.trimStart()), turn });
		this.captions = this.captions.slice(-8);
		this.h.captions([...this.captions]);
	}

	/** Si está sonando (o acaba de llegar audio que va a sonar). */
	private speakingNow() {
		return this.play.playing || this.play.buffered > 0.02 || performance.now() - this.pushedAt < 250;
	}

	private onFrame(pcm: Int16Array, db: number) {
		this.micDb = db;
		if (this.muted || this.ended || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
		// Mientras suena el tono de llamada, el micro lo oye: ni se escucha ni se aprende el ruido con él
		if (this.ring) return;
		if (!this.noise.push(db)) return;
		// Por turnos, fuera de tu turno no se escucha (ni se corta a Claude hablando)
		if (this.turns && !this.turnOpen) return;
		const floor = this.noise.value;
		const playing = this.turns ? false : this.speakingNow();
		// Con la voz de Claude sonando hace falta hablar más fuerte (y no saltar con el eco)
		const start = playing ? Math.max(floor + 18, -38) : Math.max(floor + 11, -52);

		if (!this.inUtt) {
			this.preroll.push(pcm);
			if (this.preroll.length > 12) this.preroll.shift();
			if (db > start) {
				this.run++;
				this.runPeak = Math.max(this.runPeak, db);
			} else {
				this.run = 0;
				this.runPeak = -100;
			}
			if (this.run >= (playing ? 8 : 4)) this.beginUtterance(playing);
			return;
		}
		this.batch.push(pcm);
		this.ep.push(db, floor);
		// Ya seguro que hablas (no era una tos ni un golpe): si Claude estaba hablando, se calla
		if (!this.confirmed && this.ep.voiced >= (this.uttPlaying || playing ? CONFIRM : CONFIRM_QUIET)) {
			this.confirmed = true;
			// Es voz: el servidor espera a que acabes (si fuera ruido, no esperaría)
			this.send({ type: 'utt_confirm' });
			if (!this.turns && this.speakingNow()) this.bargeIn();
		}
		if (this.batch.length >= 5) this.flushBatch();
		if (this.ep.done(this.turns ? TURN_END_SILENCE_MS : END_SILENCE_MS)) this.endUtterance(false);
	}

	private beginUtterance(playing: boolean) {
		this.inUtt = true;
		this.confirmed = false;
		this.uttPlaying = playing;
		this.ep.start(this.runPeak, this.run);
		this.run = 0;
		this.runPeak = -100;
		// Mientras no sabemos si hablas o es ruido, Claude baja el volumen (no se corta)
		this.setVolume(DUCK);
		this.send({ type: 'utt_start' });
		this.batch = this.preroll;
		this.preroll = [];
		this.flushBatch();
	}

	private endUtterance(cancel: boolean) {
		this.flushBatch();
		this.inUtt = false;
		this.setVolume(1);
		const real = !cancel && this.confirmed;
		// Cuánta voz había (el servidor, si no entiende nada en una frase larga, te pide que repitas)
		this.send(real ? { type: 'utt_end', voiced: this.ep.voicedMs } : { type: 'utt_cancel' });
		if (real) {
			this.serverState = 'thinking';
			if (this.turns) {
				// Te he oído: tu turno se cierra hasta que Claude conteste
				this.turnOpen = false;
				this.serverFree = false;
				this.beep(false);
			}
		}
	}

	private setVolume(v: number) {
		if (this.out && this.ctx) this.out.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05);
	}

	/** Reanuda el audio si el sistema lo ha suspendido. */
	private wakeAudio = () => {
		if (this.ended || !this.ctx || this.ctx.state === 'running' || this.ctx.state === 'closed') return;
		this.ctx.resume().catch(() => {});
	};

	private flushBatch() {
		if (!this.batch.length) return;
		const len = this.batch.reduce((n, b) => n + b.length, 0);
		const all = new Int16Array(len);
		let o = 0;
		for (const b of this.batch) {
			all.set(b, o);
			o += b.length;
		}
		this.batch = [];
		if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(all.buffer);
	}

	/** Para en seco lo que esté sonando. */
	private stopPlayback() {
		this.player?.port.postMessage({ type: 'clear' });
		this.play = { playing: false, buffered: 0 };
		this.pushedAt = 0;
		this.hangupAfterAudio = false;
	}

	/** Le has interrumpido: se calla y el servidor corta la respuesta. */
	private bargeIn() {
		this.stopPlayback();
		this.activeTurn = -1;
		this.send({ type: 'interrupt' });
	}

	// ---- Estado, niveles y final ------------------------------------------------------

	/** Pitido corto: subiendo = te toca; bajando = te he oído. */
	private beep(up: boolean) {
		const ctx = this.ctx;
		if (!ctx) return;
		const notes = up ? [880, 1320] : [1175, 784];
		let t = ctx.currentTime + 0.03;
		for (const hz of notes) {
			const osc = ctx.createOscillator();
			const g = ctx.createGain();
			osc.frequency.value = hz;
			g.gain.setValueAtTime(0, t);
			g.gain.linearRampToValueAtTime(0.18, t + 0.01);
			g.gain.setValueAtTime(0.18, t + 0.07);
			g.gain.linearRampToValueAtTime(0, t + 0.09);
			osc.connect(g).connect(ctx.destination);
			osc.start(t);
			osc.stop(t + 0.1);
			t += 0.12;
		}
	}

	/** Por turnos: tu turno se abre cuando Claude lleva un momento libre y se cierra si empieza algo. */
	private turnTick() {
		if (!this.turns || this.ended || this.ring) return;
		const free = this.serverFree && !this.speakingNow();
		if (this.turnOpen) {
			if (!free && !this.inUtt) this.turnOpen = false;
			return;
		}
		if (!free) {
			this.freeSince = 0;
			return;
		}
		const now = performance.now();
		if (!this.freeSince) this.freeSince = now;
		if (now - this.freeSince < TURN_SETTLE_MS) return;
		this.freeSince = 0;
		this.turnOpen = true;
		this.beep(true);
	}

	/** El botón del centro: si hablas, envía ya (como # en el teléfono); si habla o piensa Claude, le corta (como *). */
	tap(): 'sent' | 'cut' | null {
		if (this.ended) return null;
		if (this.inUtt) {
			if (!this.confirmed) return null;
			this.endUtterance(false);
			return 'sent';
		}
		if (this.speakingNow() || this.serverState === 'thinking') {
			this.bargeIn();
			this.serverState = 'listening';
			return 'cut';
		}
		return null;
	}

	private tick() {
		this.turnTick();
		const speaking = this.speakingNow();
		let state: CallState;
		if (this.ended) state = 'ended';
		else if (this.ring) state = 'ringing';
		else if (this.inUtt) state = 'hearing';
		else if (speaking) state = 'speaking';
		else state = this.serverState === 'thinking' ? 'thinking' : 'listening';
		const detail = state === 'thinking' ? this.tool : '';
		if (`${state}|${detail}` !== this.lastState) {
			this.lastState = `${state}|${detail}`;
			this.h.state(state, detail);
		}
		if (this.hangupAfterAudio && !speaking) {
			this.hangupAfterAudio = false;
			setTimeout(() => this.hangup(), 300);
		}
		let out = 0;
		if (this.analyser && speaking) {
			const d = new Uint8Array(this.analyser.fftSize);
			this.analyser.getByteTimeDomainData(d);
			let peak = 0;
			for (const v of d) peak = Math.max(peak, Math.abs(v - 128));
			out = Math.min(1, peak / 70);
		}
		const mic = this.muted ? 0 : Math.max(0, Math.min(1, (this.micDb - this.noise.value - 4) / 30));
		this.h.level(mic, out);
	}

	private pushCaption(c: Caption) {
		this.captions.push(c);
		this.captions = this.captions.slice(-8);
		this.h.captions([...this.captions]);
	}

	private startRing() {
		if (!this.ctx) return;
		// Tono de llamada español: 425 Hz, 1,5 s sí y 3 s no
		const osc = this.ctx.createOscillator();
		const gain = this.ctx.createGain();
		osc.frequency.value = 425;
		gain.gain.value = 0;
		osc.connect(gain).connect(this.ctx.destination);
		osc.start();
		const beep = () => {
			if (!this.ctx) return;
			const t = this.ctx.currentTime;
			gain.gain.setTargetAtTime(0.08, t, 0.01);
			gain.gain.setTargetAtTime(0, t + 1.5, 0.01);
		};
		beep();
		this.ring = { osc, gain, timer: setInterval(beep, 4500) };
	}

	private stopRing() {
		if (!this.ring) return;
		// El ruido de fondo se aprende de nuevo, ya sin el tono
		this.noise = new NoiseFloor();
		clearInterval(this.ring.timer);
		try {
			this.ring.gain.gain.cancelScheduledValues(0);
			this.ring.gain.gain.value = 0;
			this.ring.osc.stop();
		} catch {
			/* nada */
		}
		this.ring = null;
	}

	private send(m: Record<string, unknown>) {
		if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m));
	}

	private fail(msg: string) {
		this.h.error(msg);
		this.finish(msg);
	}

	private finish(reason: string) {
		if (this.ended) return;
		this.ended = true;
		this.stopRing();
		if (this.pinger) clearInterval(this.pinger);
		document.removeEventListener('visibilitychange', this.wakeAudio);
		cancelAnimationFrame(this.raf);
		this.player?.port.postMessage({ type: 'clear' });
		this.player?.disconnect();
		this.stream?.getTracks().forEach((t) => t.stop());
		this.node?.disconnect();
		try {
			if (this.ws && this.ws.readyState <= WebSocket.OPEN) this.ws.close(1000);
		} catch {
			/* nada */
		}
		this.wake?.release().catch(() => {});
		setTimeout(() => this.ctx?.close().catch(() => {}), 300);
		this.h.state('ended');
		this.h.ended(reason);
	}
}
