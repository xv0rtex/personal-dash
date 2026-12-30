// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Texto → voz en streaming: PCM de 16 bits a 24 kHz para la web y μ-law a 8 kHz
// (lo que usa el teléfono) para Twilio. La voz es Charlie (ElevenLabs); si ElevenLabs
// falla (sin créditos, caído…), la llamada sigue con la voz de OpenAI.
import { config } from './config.js';

export type VoiceFormat = 'pcm_24000' | 'ulaw_8000';

/** Por qué ha fallado la voz. fatal: no tiene sentido reintentar (sin créditos, clave mala…). */
export class TtsError extends Error {
	constructor(
		message: string,
		public kind: 'quota' | 'key' | 'blocked' | 'busy' | 'timeout' | 'other',
		public fatal = false
	) {
		super(message);
	}
}

/** ElevenLabs devuelve 401 tanto con la clave mala como sin créditos: hay que mirar el detalle. */
async function elevenError(res: Response): Promise<TtsError> {
	const raw = await res.text().catch(() => '');
	let status = '';
	let message = raw.slice(0, 300);
	try {
		const d = JSON.parse(raw) as { detail?: { status?: string; message?: string } | string };
		if (d.detail && typeof d.detail === 'object') {
			status = d.detail.status ?? '';
			message = d.detail.message ?? message;
		} else if (typeof d.detail === 'string') message = d.detail;
	} catch {
		/* no es JSON */
	}
	const all = `${status} ${message}`;
	if (/quota|credits|character limit/i.test(all) || res.status === 402)
		return new TtsError('ElevenLabs: te has quedado sin créditos este mes (mira tu plan en elevenlabs.io)', 'quota', true);
	if (/unusual|abuse|free tier|free users/i.test(all))
		return new TtsError(`ElevenLabs ha bloqueado el plan gratuito para esta cuenta: ${message}`, 'blocked', true);
	if (res.status === 401 || /invalid_api_key|api key/i.test(all)) return new TtsError('ElevenLabs rechaza la clave: revisa ELEVENLABS_API_KEY', 'key', true);
	if (res.status === 429 || /concurrent|busy/i.test(all)) return new TtsError(`ElevenLabs está saturado (${status || res.status})`, 'busy');
	return new TtsError(`ElevenLabs ${res.status}: ${status ? `${status} · ` : ''}${message}`, 'other');
}

const FIRST_BYTE_MS = 8_000;
const STALL_MS = 6_000;
/** Charlie («Deep, Confident, Energetic»): la voz fija de las llamadas */
export const DEFAULT_VOICE = 'IKne3meq5aSn9XLyUdCD';

/** La voz de las llamadas: la del .env o, si no hay, Charlie. No se cambia desde la web. */
export async function defaultVoice(): Promise<string> {
	return config.elevenVoice || DEFAULT_VOICE;
}

/**
 * Sintetiza una frase y va llamando a onChunk con trozos de audio (en PCM, siempre de
 * longitud par). previous ayuda a que la entonación encaje entre frases.
 */
export async function speak(
	text: string,
	voiceId: string,
	onChunk: (pcm: Buffer) => void,
	opts: { signal?: AbortSignal; previous?: string; format?: VoiceFormat } = {}
): Promise<void> {
	const format = opts.format ?? 'pcm_24000';
	const align = format.startsWith('pcm') ? 2 : 1;
	const url = `${config.elevenApi}/v1/text-to-speech/${encodeURIComponent(voiceId)}/stream?output_format=${format}`;
	// Si ElevenLabs tarda en empezar o se queda parado a mitad, se corta (y la llamada reintenta)
	const watch = new AbortController();
	let timer = setTimeout(() => watch.abort(new Error('ElevenLabs no responde')), FIRST_BYTE_MS);
	const signal = opts.signal ? AbortSignal.any([opts.signal, watch.signal]) : watch.signal;
	try {
		const res = await fetch(url, {
			method: 'POST',
			headers: { 'xi-api-key': config.elevenKey, 'content-type': 'application/json', accept: 'audio/*' },
			body: JSON.stringify({
				text,
				model_id: config.elevenModel,
				previous_text: opts.previous || undefined,
				voice_settings: { stability: 0.5, similarity_boost: 0.75 }
			}),
			signal
		});
		if (!res.ok || !res.body) throw await elevenError(res);
		let carry: Buffer | null = null;
		let first = true;
		for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
			clearTimeout(timer);
			timer = setTimeout(() => watch.abort(new Error('ElevenLabs se ha quedado parado')), STALL_MS);
			let buf: Buffer = Buffer.from(chunk);
			if (carry) {
				buf = Buffer.concat([carry, buf]);
				carry = null;
			}
			// Por si llega con cabecera WAV: esos bytes sonarían como un chasquido al empezar la frase
			if (first) {
				if (buf.length < 64 && buf.subarray(0, 4).toString('latin1') === 'RIFF') {
					carry = buf;
					continue;
				}
				first = false;
				buf = stripWav(buf);
			}
			if (buf.length % align) {
				carry = buf.subarray(buf.length - 1);
				buf = buf.subarray(0, buf.length - 1);
			}
			if (buf.length) onChunk(buf);
		}
	} catch (e) {
		if (watch.signal.aborted && !opts.signal?.aborted) throw new TtsError((watch.signal.reason as Error).message, 'timeout');
		throw e;
	} finally {
		clearTimeout(timer);
	}
}

/** Quita la cabecera RIFF/WAVE si la hay (se queda con lo que va después del bloque «data»). */
export function stripWav(buf: Buffer): Buffer {
	if (buf.length < 12 || buf.subarray(0, 4).toString('latin1') !== 'RIFF' || buf.subarray(8, 12).toString('latin1') !== 'WAVE') return buf;
	const data = buf.indexOf('data', 12, 'latin1');
	return data >= 0 && data + 8 <= buf.length ? buf.subarray(data + 8) : buf;
}

// ---- Voz de respaldo: OpenAI ------------------------------------------------------

export const fallbackAvailable = () => config.ttsFallback && !!config.openaiKey;

/**
 * La misma frase con la voz de OpenAI (gpt-4o-mini-tts, PCM a 24 kHz en streaming).
 * Para el teléfono se pasa a μ-law a 8 kHz aquí mismo.
 */
export async function speakOpenAI(text: string, onChunk: (audio: Buffer) => void, opts: { signal?: AbortSignal; format?: VoiceFormat } = {}): Promise<void> {
	const watch = new AbortController();
	let timer = setTimeout(() => watch.abort(new Error('OpenAI no responde')), FIRST_BYTE_MS);
	const signal = opts.signal ? AbortSignal.any([opts.signal, watch.signal]) : watch.signal;
	const toPhone = opts.format === 'ulaw_8000' ? new PcmToUlaw() : null;
	try {
		const res = await fetch(`${config.openaiApi}/audio/speech`, {
			method: 'POST',
			headers: { authorization: `Bearer ${config.openaiKey}`, 'content-type': 'application/json' },
			body: JSON.stringify({
				model: config.openaiTtsModel,
				voice: config.openaiTtsVoice,
				input: text,
				instructions: 'Habla en español de España, con acento peninsular. Tono cercano, seguro y con energía, como en una llamada de teléfono.',
				response_format: 'pcm'
			}),
			signal
		});
		if (!res.ok || !res.body) throw new TtsError(`OpenAI (voz) ${res.status}: ${(await res.text().catch(() => '')).slice(0, 200)}`, 'other');
		let carry: Buffer | null = null;
		for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
			clearTimeout(timer);
			timer = setTimeout(() => watch.abort(new Error('OpenAI se ha quedado parado')), STALL_MS);
			let buf = Buffer.from(chunk);
			if (carry) {
				buf = Buffer.concat([carry, buf]);
				carry = null;
			}
			if (buf.length % 2) {
				carry = buf.subarray(buf.length - 1);
				buf = buf.subarray(0, buf.length - 1);
			}
			if (!buf.length) continue;
			const out = toPhone ? toPhone.push(buf) : buf;
			if (out.length) onChunk(out);
		}
	} catch (e) {
		if (watch.signal.aborted && !opts.signal?.aborted) throw new TtsError((watch.signal.reason as Error).message, 'timeout');
		throw e;
	} finally {
		clearTimeout(timer);
	}
}

/** PCM 16 bits a 24 kHz → μ-law a 8 kHz (media de 3 muestras como filtro y G.711). */
export class PcmToUlaw {
	private rest: number[] = [];

	push(pcm: Buffer): Buffer {
		const samples: number[] = this.rest;
		for (let i = 0; i + 1 < pcm.length; i += 2) samples.push(pcm.readInt16LE(i));
		const n = Math.floor(samples.length / 3);
		const out = Buffer.alloc(n);
		for (let k = 0; k < n; k++) out[k] = linearToUlaw((samples[3 * k] + samples[3 * k + 1] + samples[3 * k + 2]) / 3);
		this.rest = samples.slice(n * 3);
		return out;
	}
}

export function linearToUlaw(sample: number): number {
	const BIAS = 0x84;
	const CLIP = 32635;
	let s = Math.round(sample);
	const sign = s < 0 ? 0x80 : 0;
	if (s < 0) s = -s;
	if (s > CLIP) s = CLIP;
	s += BIAS;
	let exp = 7;
	for (let mask = 0x4000; (s & mask) === 0 && exp > 0; exp--, mask >>= 1);
	const man = (s >> (exp + 3)) & 0x0f;
	return ~(sign | (exp << 4) | man) & 0xff;
}

/** Una frase entera en MP3 (para los avisos del teléfono, que se guardan y reutilizan). */
export async function synthesizeMp3(text: string, voiceId: string): Promise<Buffer> {
	const url = `${config.elevenApi}/v1/text-to-speech/${encodeURIComponent(voiceId)}?output_format=mp3_22050_32`;
	const res = await fetch(url, {
		method: 'POST',
		headers: { 'xi-api-key': config.elevenKey, 'content-type': 'application/json', accept: 'audio/mpeg' },
		body: JSON.stringify({ text, model_id: config.elevenModel, voice_settings: { stability: 0.5, similarity_boost: 0.75 } }),
		signal: AbortSignal.timeout(30_000)
	});
	if (!res.ok) throw new Error(`ElevenLabs ${res.status}: ${(await res.text().catch(() => '')).slice(0, 200)}`);
	return Buffer.from(await res.arrayBuffer());
}

/**
 * Un texto entero a MP3 con la voz de TARS (para el dashboard: el resumen de noticias). Si
 * ElevenLabs falla, con la voz de OpenAI. Devuelve el audio y lo gastado.
 */
export async function speakMp3(text: string, signal?: AbortSignal): Promise<{ audio: Buffer; model: string; chars: number }> {
	const voice = await defaultVoice();
	try {
		if (!config.elevenKey) throw new TtsError('Sin ElevenLabs', 'key', true);
		const res = await fetch(`${config.elevenApi}/v1/text-to-speech/${encodeURIComponent(voice)}?output_format=mp3_44100_128`, {
			method: 'POST',
			headers: { 'xi-api-key': config.elevenKey, 'content-type': 'application/json', accept: 'audio/mpeg' },
			body: JSON.stringify({ text, model_id: config.elevenModel, voice_settings: { stability: 0.5, similarity_boost: 0.75 } }),
			signal: signal ?? AbortSignal.timeout(90_000)
		});
		if (!res.ok) throw await elevenError(res);
		return { audio: Buffer.from(await res.arrayBuffer()), model: config.elevenModel, chars: text.length };
	} catch (e) {
		if (!fallbackAvailable()) throw e;
		console.warn('[voz] ElevenLabs no va para el MP3, uso OpenAI:', e instanceof Error ? e.message : e);
		const res = await fetch(`${config.openaiApi}/audio/speech`, {
			method: 'POST',
			headers: { authorization: `Bearer ${config.openaiKey}`, 'content-type': 'application/json' },
			body: JSON.stringify({ model: config.openaiTtsModel, voice: config.openaiTtsVoice, input: text.slice(0, 4000), response_format: 'mp3' }),
			signal: signal ?? AbortSignal.timeout(90_000)
		});
		if (!res.ok) throw new TtsError(`OpenAI TTS ${res.status}`, 'other');
		return { audio: Buffer.from(await res.arrayBuffer()), model: config.openaiTtsModel, chars: Math.min(text.length, 4000) };
	}
}
