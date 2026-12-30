// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// TMDB (themoviedb.org): buscas una peli o una serie y salen quién la hizo, su duración (las pelis) y su carátula. Gratis, con tu clave.
// Solo le llega el título que escribes.
import { config, integrations } from '../config';
import { cached, fetchJson } from '../cache';
import { bestFilm, isPoster, toFilm, toShow, type Film, type TmdbMovie, type TmdbShow } from '../film-rules';

const API = process.env.TMDB_API_BASE || 'https://api.themoviedb.org/3';
const IMAGES = process.env.TMDB_IMAGE_BASE || 'https://image.tmdb.org/t/p';
const DAY = 86_400_000;

function get<T>(path: string, params: Record<string, string>): Promise<T> {
	const q = new URLSearchParams({ language: 'es-ES', ...params });
	// Vale el token largo o la clave corta: en su web salen los dos juntos
	const short = /^[0-9a-f]{32}$/i.test(config.tmdbToken);
	if (short) q.set('api_key', config.tmdbToken);
	return fetchJson<T>(`${API}${path}?${q}`, { headers: { accept: 'application/json', ...(short ? {} : { authorization: `Bearer ${config.tmdbToken}` }) }, timeoutMs: 6000 }).catch((e) => {
		console.error('[tmdb]', path, e instanceof Error ? e.message.slice(0, 80).replace(/api_key=\w+/, '') : e);
		throw new Error(/^401/.test(e instanceof Error ? e.message : '') ? 'TMDB no acepta la clave: revisa TMDB_TOKEN en el .env' : 'La base de datos de pelis y series no contesta');
	});
}

const detail = (kind: Film['kind'], id: number): Promise<Film> =>
	kind === 'serie'
		? cached(`tmdb:s:${id}`, DAY, () => get<TmdbShow>(`/tv/${id}`, {})).then(toShow)
		: cached(`tmdb:m:${id}`, DAY, () => get<TmdbMovie>(`/movie/${id}`, { append_to_response: 'credits' })).then(toFilm);

/** Las ocho primeras, ya completas (la búsqueda no trae director ni duración: se piden aparte). Sin `kind`, pelis y series juntas. */
export async function searchFilms(query: string, kind?: Film['kind']): Promise<Film[]> {
	const q = query.trim().replace(/\s+/g, ' ').slice(0, 120);
	if (q.length < 2) return [];
	return cached(`tmdb:q:${kind ?? 'todo'}:${q.toLowerCase()}`, DAY, async () => {
		const { results } = await get<{ results: { id: number; media_type?: string }[] }>(kind === 'serie' ? '/search/tv' : kind ? '/search/movie' : '/search/multi', { query: q, include_adult: 'false' });
		const found = results.flatMap((r) => {
			const k = kind ?? (r.media_type === 'tv' ? 'serie' : r.media_type === 'movie' ? 'peli' : null);
			return k ? [{ id: r.id, kind: k }] : [];
		});
		const films = await Promise.allSettled(found.slice(0, 8).map((r) => detail(r.kind, r.id)));
		const ok = films.flatMap((f) => (f.status === 'fulfilled' ? [f.value] : []));
		if (!ok.length && found.length) throw new Error('La base de datos de pelis y series no contesta');
		return ok;
	});
}

/** Lo que falta de una peli o una serie que apunta TARS, solo si el título coincide. Si TMDB falla, se queda sin ello. */
export async function completeFilm(kind: Film['kind'], title: string, author?: string): Promise<Film | null> {
	if (!integrations.tmdb()) return null;
	return findFilm(kind, title, author).catch(() => null);
}

/** Lo mismo, pero si TMDB falla lo dice: así se distingue de «no está» y se vuelve a buscar otro día */
export const findFilm = async (kind: Film['kind'], title: string, author?: string) => bestFilm(await searchFilms(title, kind), title, author);

/** La imagen de una carátula. El navegador la guarda un mes; aquí no se queda. */
export async function fetchPoster(file: string, small: boolean): Promise<{ type: string; data: ArrayBuffer }> {
	if (!isPoster(file)) throw new Error('Carátula no válida');
	const r = await fetch(`${IMAGES}/${small ? 'w154' : 'w500'}${file}`, { signal: AbortSignal.timeout(8000) });
	const type = r.headers.get('content-type')?.split(';')[0] ?? '';
	if (!r.ok || !/^image\/(jpeg|png|webp)$/.test(type)) throw new Error('TMDB no da esa carátula');
	return { type, data: await r.arrayBuffer() };
}
