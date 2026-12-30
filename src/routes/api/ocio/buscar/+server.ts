// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error, json } from '@sveltejs/kit';
import { integrations } from '#lib/server/config.ts';
import { errMsg } from '#lib/server/http.ts';
import { searchBooks } from '#lib/server/integrations/books.ts';
import { searchFilms } from '#lib/server/integrations/tmdb.ts';

/** ?q=título: pelis y series, con quién las hizo y su duración. Con &k=libro, libros con su portada */
export async function GET({ url }) {
	const q = url.searchParams.get('q') ?? '';
	const books = url.searchParams.get('k') === 'libro';
	if (!books && !integrations.tmdb()) error(404, 'Falta TMDB_TOKEN en el .env');
	try {
		return json(books ? await searchBooks(q) : await searchFilms(q));
	} catch (e) {
		error(502, errMsg(e));
	}
}
