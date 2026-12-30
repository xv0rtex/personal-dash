// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// OpenAI solo para transcribir audio (notas de voz) a texto.
import { config } from '../config';

const EXT: Record<string, string> = {
	'audio/webm': 'webm',
	'audio/ogg': 'ogg',
	'audio/opus': 'ogg',
	'audio/mp4': 'm4a',
	'audio/x-m4a': 'm4a',
	'audio/m4a': 'm4a',
	'audio/aac': 'm4a',
	'audio/mpeg': 'mp3',
	'audio/mp3': 'mp3',
	'audio/wav': 'wav',
	'audio/x-wav': 'wav',
	'audio/flac': 'flac'
};

export const MAX_AUDIO = 20 * 1024 * 1024;

export function audioExt(mime: string): string | null {
	return EXT[mime.split(';')[0].trim().toLowerCase()] ?? null;
}

async function call(model: string, audio: Blob, ext: string): Promise<string> {
	const form = new FormData();
	form.append('file', audio, `nota.${ext}`);
	form.append('model', model);
	form.append('language', 'es');
	form.append('response_format', 'json');
	const res = await fetch(`${config.openaiApi}/audio/transcriptions`, {
		method: 'POST',
		headers: { authorization: `Bearer ${config.openaiKey}` },
		body: form,
		signal: AbortSignal.timeout(60_000)
	});
	const data = (await res.json().catch(() => null)) as { text?: string; error?: { message?: string; code?: string } } | null;
	if (!res.ok) {
		const err = new Error(`OpenAI ${res.status}: ${data?.error?.message ?? 'error'}`) as Error & { status: number };
		err.status = res.status;
		throw err;
	}
	return (data?.text ?? '').trim();
}

/**
 * Pasa audio a texto en español. usage: para Ajustes › Consumo (de dónde viene y cuánto
 * dura; si no se sabe la duración, se estima por el tamaño).
 */
export async function transcribe(audio: Blob, mime: string, usage?: { source: string; seconds?: number }): Promise<string> {
	const text = await transcribeRaw(audio, mime);
	if (usage) {
		try {
			const { recordUsage } = await import('../usage');
			// Opus/AAC de notas de voz: unos 4 KB por segundo
			const seconds = usage.seconds ?? Math.max(1, audio.size / 4000);
			recordUsage(usage.source, [{ service: 'stt', model: config.openaiTranscribeModel, units: Math.round(seconds * 10) / 10 }]);
		} catch (e) {
			console.warn('[consumo]', e instanceof Error ? e.message : e);
		}
	}
	return text;
}

async function transcribeRaw(audio: Blob, mime: string): Promise<string> {
	if (!config.openaiKey) throw new Error('Falta OPENAI_API_KEY en el .env');
	const ext = audioExt(mime);
	if (!ext) throw new Error(`Formato de audio no soportado (${mime})`);
	if (audio.size > MAX_AUDIO) throw new Error('La nota de voz es demasiado larga');
	try {
		return await call(config.openaiTranscribeModel, audio, ext);
	} catch (e) {
		const st = (e as { status?: number }).status;
		if (st === 401) throw new Error('OpenAI rechaza la clave (401): revisa OPENAI_API_KEY');
		if (st === 429) throw new Error('OpenAI: sin saldo o demasiadas peticiones (429)');
		// Si el modelo configurado no existe, probamos con whisper-1
		if ((st === 400 || st === 404) && config.openaiTranscribeModel !== 'whisper-1') return call('whisper-1', audio, ext);
		throw e;
	}
}
