// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// TMDB (themoviedb.org): buscas una peli y salen su director y su duración. Gratis, con tu clave.
// Solo le llega el título que escribes.
import { config, integrations } from '../config';
import { cached, fetchJson } from '../cache';
import { bestFilm, isPoster, toFilm, type Film, type TmdbMovie } from '../film-rules';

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
		throw new Error(/^401/.test(e instanceof Error ? e.message : '') ? 'TMDB no acepta la clave: revisa TMDB_TOKEN en el .env' : 'La base de datos de pelis no contesta');
	});
}

/** Las seis primeras, ya con director y duración (la búsqueda no los trae: se piden aparte) */
export async function searchFilms(query: string): Promise<Film[]> {
	const q = query.trim().replace(/\s+/g, ' ').slice(0, 120);
	if (q.length < 2) return [];
	return cached(`tmdb:q:${q.toLowerCase()}`, DAY, async () => {
		const { results } = await get<{ results: { id: number }[] }>('/search/movie', { query: q, include_adult: 'false' });
		const films = await Promise.allSettled(results.slice(0, 6).map((r) => cached(`tmdb:m:${r.id}`, DAY, () => get<TmdbMovie>(`/movie/${r.id}`, { append_to_response: 'credits' }))));
		const ok = films.flatMap((f) => (f.status === 'fulfilled' ? [toFilm(f.value)] : []));
		if (!ok.length && results.length) throw new Error('La base de datos de pelis no contesta');
		return ok;
	});
}

/** Lo que falta de una peli que apunta TARS, solo si el título coincide. Si TMDB falla, se queda sin ello. */
export async function completeFilm(title: string, author?: string): Promise<Film | null> {
	if (!integrations.tmdb()) return null;
	try {
		return bestFilm(await searchFilms(title), title, author);
	} catch {
		return null;
	}
}

/** Lo mismo, pero si TMDB falla lo dice: así se distingue de «no está» y se vuelve a buscar otro día */
export const findFilm = async (title: string, author?: string) => bestFilm(await searchFilms(title), title, author);

/** La imagen de una carátula. El navegador la guarda un mes; aquí no se queda. */
export async function fetchPoster(file: string, small: boolean): Promise<{ type: string; data: ArrayBuffer }> {
	if (!isPoster(file)) throw new Error('Carátula no válida');
	const r = await fetch(`${IMAGES}/${small ? 'w154' : 'w500'}${file}`, { signal: AbortSignal.timeout(8000) });
	const type = r.headers.get('content-type')?.split(';')[0] ?? '';
	if (!r.ok || !/^image\/(jpeg|png|webp)$/.test(type)) throw new Error('TMDB no da esa carátula');
	return { type, data: await r.arrayBuffer() };
}
