// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error, json } from '@sveltejs/kit';
import { integrations } from '#lib/server/config.ts';
import { errMsg } from '#lib/server/http.ts';
import { searchFilms } from '#lib/server/integrations/tmdb.ts';

/** ?q=título: pelis con su director y su duración */
export async function GET({ url }) {
	if (!integrations.tmdb()) error(404, 'Falta TMDB_TOKEN en el .env');
	try {
		return json(await searchFilms(url.searchParams.get('q') ?? ''));
	} catch (e) {
		error(502, errMsg(e));
	}
}
