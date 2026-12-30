// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error, json } from '@sveltejs/kit';
import { integrations } from '#lib/server/config.ts';
import { errMsg } from '#lib/server/http.ts';
import { audioExt, MAX_AUDIO, transcribe } from '#lib/server/integrations/openai.ts';

// Cuerpo: el audio tal cual, con su content-type (audio/webm, audio/mp4…)
export async function POST({ request }) {
	if (!integrations.voice()) error(503, 'Falta OPENAI_API_KEY en el .env');
	const mime = request.headers.get('content-type') ?? '';
	if (!audioExt(mime)) error(415, `Formato de audio no soportado (${mime || 'sin tipo'})`);
	const len = Number(request.headers.get('content-length') ?? 0);
	if (len > MAX_AUDIO) error(413, 'La nota de voz es demasiado larga');
	const buf = await request.arrayBuffer();
	if (buf.byteLength < 800) error(400, 'No se ha grabado nada');
	if (buf.byteLength > MAX_AUDIO) error(413, 'La nota de voz es demasiado larga');
	try {
		const text = await transcribe(new Blob([buf], { type: mime }), mime, { source: 'dictado' });
		if (!text) error(422, 'No he entendido nada en el audio');
		return json({ text });
	} catch (e) {
		if (e && typeof e === 'object' && 'status' in e && typeof (e as { status: unknown }).status === 'number' && 'body' in e) throw e;
		console.error('[voz]', e);
		error(500, errMsg(e));
	}
}
