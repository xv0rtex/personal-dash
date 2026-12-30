// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Voz → texto con OpenAI. Recibe PCM de 16 bits mono de cada frase dicha
// (16 kHz desde la web, 8 kHz desde el teléfono).
import { config } from './config.js';

function wav(pcm: Buffer, RATE: number): Buffer {
	const h = Buffer.alloc(44);
	h.write('RIFF', 0);
	h.writeUInt32LE(36 + pcm.length, 4);
	h.write('WAVE', 8);
	h.write('fmt ', 12);
	h.writeUInt32LE(16, 16);
	h.writeUInt16LE(1, 20); // PCM
	h.writeUInt16LE(1, 22); // mono
	h.writeUInt32LE(RATE, 24);
	h.writeUInt32LE(RATE * 2, 28);
	h.writeUInt16LE(2, 32);
	h.writeUInt16LE(16, 34);
	h.write('data', 36);
	h.writeUInt32LE(pcm.length, 40);
	return Buffer.concat([h, pcm]);
}

// Nombres propios que la transcripción suele destrozar
const HINT =
	`Conversación en español de España${config.userName ? ` con ${config.userName}` : ''}. Puede mencionar: ${[config.vocabulary, 'Proxmox, Home Assistant, Google Calendar, Telegram, Claude, TARS, GitHub, Obsidian, openGym'].filter(Boolean).join(', ')}.`;

export async function transcribe(pcm: Buffer, rate: number, signal?: AbortSignal): Promise<string> {
	const send = async (model: string) => {
		const form = new FormData();
		form.append('file', new Blob([new Uint8Array(wav(pcm, rate))], { type: 'audio/wav' }), 'frase.wav');
		form.append('model', model);
		form.append('language', 'es');
		form.append('prompt', HINT);
		form.append('response_format', 'json');
		const res = await fetch(`${config.openaiApi}/audio/transcriptions`, {
			method: 'POST',
			headers: { authorization: `Bearer ${config.openaiKey}` },
			body: form,
			signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(12_000)]) : AbortSignal.timeout(12_000)
		});
		const data = (await res.json().catch(() => null)) as { text?: string; error?: { message?: string } } | null;
		if (!res.ok) throw Object.assign(new Error(`OpenAI ${res.status}: ${data?.error?.message ?? 'error'}`), { status: res.status });
		return (data?.text ?? '').trim();
	};
	try {
		return await send(config.openaiModel);
	} catch (e) {
		const st = (e as { status?: number }).status;
		if ((st === 400 || st === 404) && config.openaiModel !== 'whisper-1') return send('whisper-1');
		// Tiempo agotado, error de red o 5xx/429: un reintento
		if (signal?.aborted || (st && st < 429)) throw e;
		console.warn('[voz] transcripción falló, reintento:', e instanceof Error ? e.message : e);
		return send(config.openaiModel);
	}
}

/** Lo que Whisper y compañía «oyen» en el silencio o el ruido: lo descartamos. */
export function isNoise(text: string): boolean {
	const t = text
		.toLowerCase()
		.replace(/[¡!¿?.,…\s]+/g, ' ')
		.trim();
	if (!t || t.length < 2) return true;
	return [
		'gracias',
		'gracias por ver el video',
		'subtítulos realizados por la comunidad de amara org',
		'subtitulado por la comunidad de amara org',
		'suscríbete',
		'música',
		'ah',
		'eh',
		'mm',
		'hmm'
	].includes(t);
}
