// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Audio de una llamada grabada: se pide al servidor de voz (firmado) y se pasa tal cual,
// respetando Range para que el reproductor pueda saltar a cualquier punto.
import { error, json } from '@sveltejs/kit';
import { callsEnabled, recordingRequest } from '#lib/server/calls.ts';
import { errMsg } from '#lib/server/http.ts';

async function upstream(file: string, method: string, request: Request) {
	if (!callsEnabled()) error(404, 'No hay servidor de voz');
	try {
		return await recordingRequest(file, { method, range: request.headers.get('range'), signal: request.signal });
	} catch (e) {
		error(424, `No llego al servidor de voz (${errMsg(e)})`);
	}
}

export async function GET({ params, request, url }) {
	const res = await upstream(params.file, 'GET', request);
	if (res.status === 404) error(404, 'Esa grabación ya no existe');
	if (!res.ok && res.status !== 206) error(424, `El servidor de voz responde ${res.status}`);
	const headers = new Headers({ 'content-type': 'audio/wav', 'accept-ranges': 'bytes', 'cache-control': 'private, max-age=3600' });
	for (const h of ['content-length', 'content-range']) {
		const v = res.headers.get(h);
		if (v) headers.set(h, v);
	}
	// ?descargar: se baja como fichero en vez de reproducirse
	if (url.searchParams.has('descargar')) headers.set('content-disposition', `attachment; filename="llamada-${params.file}.wav"`);
	return new Response(res.body, { status: res.status, headers });
}

export async function DELETE({ params, request }) {
	const res = await upstream(params.file, 'DELETE', request);
	if (res.status === 404) error(404, 'Esa grabación ya no existe');
	if (!res.ok) error(424, `El servidor de voz responde ${res.status}`);
	return json({ ok: true });
}
