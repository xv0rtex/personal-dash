// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// De la respuesta de TMDB a lo que guarda el dashboard (con pruebas en film-rules.test.ts)
export type TmdbMovie = { id: number; title?: string; original_title?: string; release_date?: string; runtime?: number | null; poster_path?: string | null; credits?: { crew?: { job?: string; name?: string }[] } };
export type TmdbShow = { id: number; name?: string; original_name?: string; first_air_date?: string; poster_path?: string | null; created_by?: { name?: string }[] };
export type Film = { kind: 'peli' | 'serie'; id: number; title: string; original: string | null; year: number | null; author: string | null; minutes: number | null; poster: string | null };

/** El nombre de archivo que da TMDB, «/abc.jpg», y nada más: con él se pide la imagen */
export const isPoster = (v: unknown): v is string => typeof v === 'string' && /^\/[A-Za-z0-9_-]{1,80}\.(jpg|jpeg|png|webp)$/.test(v);

export function toFilm(m: TmdbMovie): Film {
	const title = m.title?.trim() || m.original_title?.trim() || 'Sin título';
	const directors = [...new Set((m.credits?.crew ?? []).filter((c) => c.job === 'Director' && c.name).map((c) => c.name!))];
	return {
		kind: 'peli',
		id: m.id,
		title,
		original: m.original_title && m.original_title !== title ? m.original_title : null,
		year: Number(m.release_date?.slice(0, 4)) || null,
		author: directors.slice(0, 3).join(', ').slice(0, 120) || null,
		// 0 es «no se sabe»
		minutes: m.runtime && m.runtime > 0 ? m.runtime : null,
		poster: isPoster(m.poster_path) ? m.poster_path : null
	};
}

/** Una serie se apunta entera: sin temporadas, capítulos ni duración */
export function toShow(s: TmdbShow): Film {
	const title = s.name?.trim() || s.original_name?.trim() || 'Sin título';
	const by = [...new Set((s.created_by ?? []).flatMap((c) => (c.name ? [c.name] : [])))];
	return {
		kind: 'serie',
		id: s.id,
		title,
		original: s.original_name && s.original_name !== title ? s.original_name : null,
		year: Number(s.first_air_date?.slice(0, 4)) || null,
		author: by.slice(0, 3).join(', ').slice(0, 120) || null,
		minutes: null,
		poster: isPoster(s.poster_path) ? s.poster_path : null
	};
}

const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/[^\p{L}\p{N}]+/gu, '');

/** La que se llama igual (en español o en su idioma). Si hay varias, la del director que diga o, si no, la primera. */
export function bestFilm(films: Film[], title: string, author?: string): Film | null {
	const same = films.filter((f) => fold(f.title) === fold(title) || (f.original && fold(f.original) === fold(title)));
	if (!author) return same[0] ?? null;
	const who = fold(author);
	return same.find((f) => f.author && (fold(f.author).includes(who) || who.includes(fold(f.author)))) ?? null;
}
