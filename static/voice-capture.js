// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// AudioWorklet: baja el micro a 16 kHz mono y manda tramas de 20 ms (PCM 16 bits)
// con su nivel en dB para que la página detecte cuándo hablas.
class Capture extends AudioWorkletProcessor {
	constructor() {
		super();
		this.ratio = sampleRate / 16000;
		this.pos = 0; // posición fraccionaria en la entrada
		this.frame = new Int16Array(320); // 20 ms a 16 kHz
		this.n = 0;
		this.sum = 0;
		this.prev = 0;
	}

	process(inputs) {
		const input = inputs[0];
		if (!input || !input[0]) return true;
		const ch = input[0];
		// Remuestreo lineal sencillo (con un promedio previo para no meter aliasing gordo)
		let i = this.pos;
		while (i < ch.length) {
			const k = Math.floor(i);
			const a = k > 0 ? ch[k - 1] : this.prev;
			const b = ch[k];
			const s = Math.max(-1, Math.min(1, (a + b) / 2));
			this.frame[this.n++] = s < 0 ? s * 0x8000 : s * 0x7fff;
			this.sum += s * s;
			if (this.n === this.frame.length) {
				const rms = Math.sqrt(this.sum / this.n);
				const db = rms > 0 ? 20 * Math.log10(rms) : -100;
				this.port.postMessage({ pcm: this.frame.buffer, db }, [this.frame.buffer]);
				this.frame = new Int16Array(320);
				this.n = 0;
				this.sum = 0;
			}
			i += this.ratio;
		}
		this.pos = i - ch.length;
		this.prev = ch[ch.length - 1];
		return true;
	}
}

registerProcessor('voice-capture', Capture);
