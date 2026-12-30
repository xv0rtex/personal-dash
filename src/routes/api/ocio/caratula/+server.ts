// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error, json } from '@sveltejs/kit';
import { errMsg } from '#lib/server/http.ts';
import { ownCover } from '#lib/server/book-rules.ts';
import { fillPosters, getCover } from '#lib/server/ocio.ts';
import { fetchBookCover } from '#lib/server/integrations/books.ts';
import { fetchPoster } from '#lib/server/integrations/tmdb.ts';

/** ?f=/abc.jpg (y &s=1 en pequeño): la portada, a través del servidor para que el navegador no hable con nadie más */
export async function GET({ url }) {
	try {
		const f = url.searchParams.get('f') ?? '';
		const small = url.searchParams.has('s');
		const own = ownCover(f);
		const { type, data } = own ? await mine(own) : await (f.startsWith('/') ? fetchPoster : fetchBookCover)(f, small);
		return new Response(data, { headers: { 'content-type': type, 'cache-control': 'private, max-age=2592000, immutable' } });
	} catch (e) {
		error(404, errMsg(e));
	}
}

async function mine(id: number) {
	const c = getCover(id);
	if (!c) throw new Error('Esa portada ya no está');
	return { type: c.type, data: new Uint8Array(c.data).buffer };
}

/** Busca la portada de lo que aún no la tiene */
export async function POST() {
	try {
		return json({ filled: await fillPosters() });
	} catch (e) {
		error(502, errMsg(e));
	}
}
