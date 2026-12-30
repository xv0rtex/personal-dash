// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error } from '@sveltejs/kit';
import { getAttachment, parseRef } from '#lib/server/mail.ts';
import { errMsg } from '#lib/server/http.ts';

// Adjuntos: siempre como descarga (nunca se abren dentro de esta web)
export async function GET({ params }) {
	if (!parseRef(params.ref) || !/^\d+$/.test(params.i)) error(400, 'Adjunto no válido');
	let f;
	try {
		f = await getAttachment(params.ref, Number(params.i));
	} catch (e) {
		error(502, errMsg(e));
	}
	const name = f.filename.replace(/[\r\n"\\]/g, '_');
	return new Response(new Uint8Array(f.content), {
		headers: {
			'content-type': 'application/octet-stream',
			'content-disposition': `attachment; filename="${name.replace(/[^\x20-\x7e]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(name)}`,
			'content-length': String(f.content.length),
			'cache-control': 'no-store',
			'x-content-type-options': 'nosniff'
		}
	});
}
