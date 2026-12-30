// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Altavoz de casa: Home Assistant (la integración «TARS») manda lo que has dicho y recibe la
// respuesta de Claude en streaming, para ir leyéndola en voz alta mientras se escribe.
//   POST { text, conversation_id, device? } → NDJSON: {"delta":"…"} … {"done":true,"text":"…"} | {"error":"…"}
// El dashboard solo hace de puente: la conversación la lleva el servidor de voz (una sesión de
// Claude Code abierta por conversación, con las mismas herramientas que las llamadas).
import { ApiError, readBody, v1 } from '#lib/server/api-v1.ts';
import { config } from '#lib/server/config.ts';
import { callsEnabled } from '#lib/server/calls.ts';
import { voiceAuth } from '#lib/server/voice-sign.ts';

export const POST = v1('assist', async ({ request }) => {
	if (!callsEnabled()) throw new ApiError(503, 'El servidor de voz no está configurado (VOICE_URL y VOICE_SECRET)');
	const b = await readBody(request);
	const text = typeof b.text === 'string' ? b.text.trim() : '';
	if (!text) throw new ApiError(400, 'Falta text');
	const auth = voiceAuth('assist');
	let res: Response;
	try {
		res = await fetch(`${config.voiceUrl}/assist`, {
			method: 'POST',
			headers: { authorization: auth, 'content-type': 'application/json' },
			body: JSON.stringify({
				text: text.slice(0, 2000),
				conversation_id: typeof b.conversation_id === 'string' ? b.conversation_id.slice(0, 100) : '',
				device: typeof b.device === 'string' ? b.device.slice(0, 80) : ''
			}),
			signal: AbortSignal.any([request.signal, AbortSignal.timeout(90_000)])
		});
	} catch (e) {
		throw new ApiError(502, `No llego al servidor de voz (${e instanceof Error ? e.message : e})`);
	}
	if (!res.ok || !res.body) {
		const data = (await res.json().catch(() => null)) as { error?: string } | null;
		throw new ApiError(502, data?.error ?? `El servidor de voz responde ${res.status}`);
	}
	// Tal cual, según llega (sin que nadie lo junte por el camino)
	return new Response(res.body, {
		headers: { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store', 'x-accel-buffering': 'no' }
	});
});
