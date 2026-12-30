// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// AudioWorklet: reproduce la voz de Claude como un chorro continuo.
// Recibe trozos de PCM 16 bits a 24 kHz y los toca seguidos, remuestreando aquí (una
// sola vez y sin cortes) al ritmo de la tarjeta de sonido. Así no hay clics en los
// empalmes entre trozos, que es lo que pasaba reproduciéndolos uno a uno.
// - Colchón: empieza a sonar con 100 ms acumulados (absorbe los tirones de la red).
// - Si se queda sin audio a mitad (la red se retrasa), se apaga en unos ms en vez de
//   cortar en seco, y vuelve con un fundido cuando hay 80 ms de nuevo.
// - «clear» (le has interrumpido): fundido de 8 ms y fuera todo lo pendiente.
const IN_RATE = 24000;

class Playback extends AudioWorkletProcessor {
	constructor() {
		super();
		this.size = IN_RATE * 180; // hasta 3 min en cola
		this.buf = new Float32Array(this.size);
		this.w = 0; // muestras escritas (contador absoluto)
		this.r = 0; // posición de lectura (absoluta, con decimales)
		this.step = IN_RATE / sampleRate;
		this.playing = false;
		this.gain = 0;
		this.tail = 0; // última muestra, para apagarla suave si falta audio
		this.clearing = false;
		this.first = true;
		this.lastReport = 0;
		this.port.onmessage = (e) => {
			const m = e.data;
			if (m.type === 'push') {
				const pcm = new Int16Array(m.pcm);
				for (let i = 0; i < pcm.length; i++) this.buf[(this.w + i) % this.size] = pcm[i] / 32768;
				this.w += pcm.length;
				if (this.w - this.r > this.size) this.r = this.w - this.size;
			} else if (m.type === 'clear') {
				this.clearing = true;
			}
		};
	}

	process(_inputs, outputs) {
		const out = outputs[0];
		const ch = out[0];
		if (!ch) return true;
		const fadeIn = 1 / (0.005 * sampleRate);
		const fadeOut = 1 / (0.008 * sampleRate);
		for (let i = 0; i < ch.length; i++) {
			if (this.clearing) {
				if (this.playing && this.gain > 0) {
					ch[i] = this.sample() * this.gain;
					this.gain -= fadeOut;
					continue;
				}
				this.r = this.w;
				this.playing = false;
				this.clearing = false;
				this.first = true;
				this.gain = 0;
				this.tail = 0;
			}
			const avail = this.w - this.r;
			if (!this.playing) {
				if (avail >= IN_RATE * (this.first ? 0.1 : 0.08)) {
					this.playing = true;
					this.first = false;
				} else {
					// Sin audio: lo último que sonó se apaga solo (sin clic)
					this.tail *= 0.995;
					ch[i] = this.tail;
					continue;
				}
			}
			if (avail < 2) {
				this.playing = false;
				this.gain = 0;
				this.tail *= 0.995;
				ch[i] = this.tail;
				continue;
			}
			if (this.gain < 1) this.gain = Math.min(1, this.gain + fadeIn);
			const s = this.sample() * this.gain;
			this.tail = s;
			ch[i] = s;
			this.r += this.step;
		}
		for (let c = 1; c < out.length; c++) out[c].set(ch);
		// Cada ~30 ms le dice a la página si está sonando (para cortar, colgar, el nivel…)
		if (currentTime - this.lastReport > 0.03) {
			this.lastReport = currentTime;
			this.port.postMessage({ playing: this.playing, buffered: Math.max(0, this.w - this.r) / IN_RATE });
		}
		return true;
	}

	sample() {
		const idx = Math.floor(this.r);
		const frac = this.r - idx;
		const a = this.buf[idx % this.size];
		const b = this.buf[(idx + 1) % this.size];
		return a + (b - a) * frac;
	}
}

registerProcessor('voice-playback', Playback);
