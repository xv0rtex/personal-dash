// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error, json } from '@sveltejs/kit';
import { errMsg } from '#lib/server/http.ts';
import { fillPosters } from '#lib/server/ocio.ts';
import { fetchPoster } from '#lib/server/integrations/tmdb.ts';

/** ?f=/abc.jpg (y &s=1 en pequeño): la carátula, a través del servidor para que el navegador no hable con TMDB */
export async function GET({ url }) {
	try {
		const { type, data } = await fetchPoster(url.searchParams.get('f') ?? '', url.searchParams.has('s'));
		return new Response(data, { headers: { 'content-type': type, 'cache-control': 'private, max-age=2592000, immutable' } });
	} catch (e) {
		error(404, errMsg(e));
	}
}

/** Busca la carátula de las pelis que aún no la tienen */
export async function POST() {
	try {
		return json({ filled: await fillPosters() });
	} catch (e) {
		error(502, errMsg(e));
	}
}
