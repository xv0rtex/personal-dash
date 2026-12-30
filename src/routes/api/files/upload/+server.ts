// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error, json } from '@sveltejs/kit';
import * as files from '#lib/server/files.ts';
import { errMsg } from '#lib/server/http.ts';

/**
 * Un trozo de una subida: ?dir=&name=&id=&offset=&total=[&overwrite=1], el cuerpo son los bytes.
 * El navegador manda trozos de 8 MB en orden; con el último queda el archivo en su sitio.
 */
export async function POST({ request, url }) {
	const q = url.searchParams;
	try {
		const data = new Uint8Array(await request.arrayBuffer());
		const r = files.uploadChunk({
			dir: q.get('dir') ?? '',
			name: q.get('name') ?? '',
			id: q.get('id') ?? '',
			offset: Number(q.get('offset')),
			total: Number(q.get('total')),
			overwrite: q.get('overwrite') === '1',
			data
		});
		return json(r);
	} catch (e) {
		if (e instanceof files.FileError) {
			const expected = (e as { expected?: number }).expected;
			if (expected !== undefined) return json({ message: e.message, expected }, { status: 409 });
			error(e.status, e.message);
		}
		error(500, errMsg(e));
	}
}

/** Cancela una subida a medias: ?dir=&id= */
export async function DELETE({ url }) {
	files.cancelUpload(url.searchParams.get('dir') ?? '', url.searchParams.get('id') ?? '');
	return json({ ok: true });
}
