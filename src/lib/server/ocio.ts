// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Libros, pelis y series: lo que tienes a medias, lo pendiente y lo terminado. Sin meta de cuántos al año:
// lo que cuenta es leer un rato cada día, y eso lo lleva el hábito de lectura.
import { db } from './db';
import { integrations } from './config';
import * as google from './integrations/google';
import { habitViews } from './habits';
import { busyOf, movieSlot } from './objetivos-rules';
import { isDate, str } from './http';
import { isPoster } from './film-rules';
import { isBookCover, ownCover } from './book-rules';
import { findFilm } from './integrations/tmdb';
import { findBook, findPages } from './integrations/books';
import { feature } from './features';
import { focusView } from './focus';
import { hhmm, localParts } from '#lib/time.ts';

export type MediaKind = 'libro' | 'peli' | 'serie';
export type MediaStatus = 'pending' | 'current' | 'done';
export type Media = {
	id: number;
	kind: MediaKind;
	title: string;
	author: string | null;
	pages: number | null;
	page: number;
	minutes: number | null;
	status: MediaStatus;
	rating: number | null;
	finished_on: string | null;
	/** De dónde sale la portada: archivo de TMDB, Apple Books, Open Library o tu foto. null: sin buscar; '': no la hay o la has quitado */
	poster: string | null;
	/** 1: ya se han buscado sus páginas */
	pages_looked: number;
	created_at: number;
	updated_at: number;
};

export const getMedia = (id: number) => db.prepare('SELECT * FROM media WHERE id = ?').get(id) as Media | undefined;
export const listMedia = () => db.prepare('SELECT * FROM media ORDER BY created_at DESC, id DESC').all() as Media[];

const int = (v: unknown, min: number, max: number, what: string): number | null => {
	if (v === null || v === undefined || v === '') return null;
	const n = Math.round(Number(v));
	if (!Number.isFinite(n) || n < min || n > max) throw new Error(`${what}: de ${min} a ${max}`);
	return n;
};

/** Comprueba y completa los datos: lo que no viene se queda como estaba */
function parse(i: Record<string, unknown>, old?: Media) {
	const has = (k: string) => i[k] !== undefined;
	const title = has('title') ? str(i.title, 160) : (old?.title ?? '');
	if (!title) throw new Error('Falta el título');
	const kind = has('kind') ? i.kind : old?.kind;
	if (kind !== 'libro' && kind !== 'peli' && kind !== 'serie') throw new Error('Tiene que ser un libro, una peli o una serie');
	const status = (has('status') ? i.status : (old?.status ?? 'pending')) as MediaStatus;
	if (!['pending', 'current', 'done'].includes(status)) throw new Error('Estado no válido');
	const pages = kind === 'libro' ? (has('pages') ? int(i.pages, 1, 20_000, 'Páginas') : (old?.pages ?? null)) : null;
	const minutes = kind === 'peli' ? (has('minutes') ? int(i.minutes, 1, 1000, 'Minutos') : (old?.minutes ?? null)) : null;
	const page = kind === 'libro' ? (has('page') ? (int(i.page, 0, 20_000, 'Página') ?? 0) : (old?.page ?? 0)) : 0;
	if (pages && page > pages) throw new Error(`El libro tiene ${pages} páginas`);
	if (has('finished_on') && i.finished_on && !isDate(i.finished_on)) throw new Error('Fecha no válida');
	const author = has('author') ? str(i.author, 120) || null : (old?.author ?? null);
	// Si cambian el título o el autor puede ser otra cosa: se vuelve a buscar. Tu foto se queda.
	const same = old?.kind === kind && ((old.title === title && old.author === author) || ownCover(old.poster) !== null);
	const given = i.poster === '' || (kind === 'libro' ? isBookCover(i.poster) : isPoster(i.poster));
	return {
		kind,
		title,
		author,
		poster: given ? (i.poster as string) : same ? old.poster : null,
		pages,
		minutes,
		page: status === 'done' && pages ? pages : page,
		status,
		rating: status === 'done' ? (has('rating') ? int(i.rating, 0, 10, 'Nota') : (old?.rating ?? null)) : null,
		finished_on: status === 'done' ? ((i.finished_on as string) || old?.finished_on || localParts().date) : null
	};
}

export function addMedia(i: Record<string, unknown>): Media {
	const m = parse(i);
	const now = Date.now();
	const dup = db.prepare("SELECT id FROM media WHERE kind = ? AND lower(title) = lower(?) AND status <> 'done'").get(m.kind, m.title);
	if (dup) throw new Error(`«${m.title}» ya está en tu lista`);
	const r = db
		.prepare('INSERT INTO media (kind, title, author, pages, page, minutes, status, rating, finished_on, poster, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
		.run(m.kind, m.title, m.author, m.pages, m.page, m.minutes, m.status, m.rating, m.finished_on, m.poster, now, now);
	return getMedia(Number(r.lastInsertRowid))!;
}

export function updateMedia(id: number, i: Record<string, unknown>): Media {
	const old = getMedia(id);
	if (!old) throw new Error('Eso ya no está en la lista');
	const m = parse(i, old);
	db.prepare('UPDATE media SET kind=?, title=?, author=?, pages=?, page=?, minutes=?, status=?, rating=?, finished_on=?, poster=?, updated_at=? WHERE id=?').run(m.kind, m.title, m.author, m.pages, m.page, m.minutes, m.status, m.rating, m.finished_on, m.poster, Date.now(), id);
	if (m.title !== old.title) db.prepare('UPDATE media SET pages_looked = 0 WHERE id = ?').run(id);
	// Has puesto otra portada en vez de tu foto, o la has quitado
	if (ownCover(old.poster) && !ownCover(m.poster)) db.prepare('DELETE FROM media_covers WHERE media_id = ?').run(id);
	return getMedia(id)!;
}

/** Tu foto como portada */
export function saveCover(id: number, data: Buffer) {
	if (!getMedia(id)) throw new Error('Eso ya no está en la lista');
	db.transaction(() => {
		db.prepare('INSERT OR REPLACE INTO media_covers (media_id, type, data) VALUES (?,?,?)').run(id, 'image/jpeg', data);
		db.prepare('UPDATE media SET poster = ? WHERE id = ?').run(`foto:${id}:${Date.now()}`, id);
	})();
}
export const getCover = (id: number) => db.prepare('SELECT type, data FROM media_covers WHERE media_id = ?').get(id) as { type: string; data: Buffer } | undefined;

export const deleteMedia = (id: number) => db.prepare('DELETE FROM media WHERE id = ?').run(id);

/** Vuelve a dejar una fila tal cual estaba (deshacer). Sin REPLACE: borraría la fila y, con ella, tu foto. */
export function restoreMedia(m: Media) {
	db.prepare('INSERT INTO media (id, kind, title, author, pages, page, minutes, status, rating, finished_on, poster, created_at, updated_at) VALUES (@id, @kind, @title, @author, @pages, @page, @minutes, @status, @rating, @finished_on, @poster, @created_at, @updated_at) ON CONFLICT(id) DO UPDATE SET kind=excluded.kind, title=excluded.title, author=excluded.author, pages=excluded.pages, page=excluded.page, minutes=excluded.minutes, status=excluded.status, rating=excluded.rating, finished_on=excluded.finished_on, poster=excluded.poster, updated_at=excluded.updated_at').run({ ...m, poster: m.poster ?? null });
}

let filling: Promise<number> | null = null;
/** Lo que falta: portada, autor o director, minutos y páginas. Devuelve cuántas cosas ha rellenado. */
export const fillPosters = () => (filling ??= fill().finally(() => (filling = null)));
async function fill() {
	const missing = listMedia().filter((m) => m.poster === null && (m.kind === 'libro' || integrations.tmdb()));
	const put = db.prepare('UPDATE media SET poster = ?, author = COALESCE(author, ?), minutes = COALESCE(minutes, ?) WHERE id = ? AND title = ? AND poster IS NULL');
	let filled = 0;
	let failed: unknown;
	const one = async (m: Media) => {
		const f = m.kind === 'libro' ? await findBook(m.title, m.author) : await findFilm(m.kind, m.title, m.author ?? undefined);
		put.run(f?.poster ?? '', f?.author ?? null, f && 'minutes' in f ? f.minutes : null, m.id, m.title);
		if (f?.poster) filled++;
	};
	// Pelis y series, de cuatro en cuatro; si TMDB no contesta, se para y lo intenta en la próxima visita
	const films = missing.filter((m) => m.kind !== 'libro');
	for (let i = 0; i < films.length && !failed; i += 4) await Promise.all(films.slice(i, i + 4).map(one)).catch((e) => (failed = e));
	// Los libros, de uno en uno: el que falla se queda para otra visita sin frenar a los demás
	for (const m of missing.filter((x) => x.kind === 'libro')) await one(m).catch((e) => (failed = e));
	// Las páginas, ya con el autor y la portada puestos. Si ya vas por una página más alta, no cuadran: fuera.
	const pages = db.prepare("UPDATE media SET pages = CASE WHEN page <= ? THEN ? END, page = CASE WHEN status = 'done' AND page = 0 THEN ? ELSE page END, pages_looked = 1 WHERE id = ? AND title = ? AND pages IS NULL");
	for (const m of listMedia().filter((x) => x.kind === 'libro' && x.pages === null && !x.pages_looked)) {
		try {
			const n = await findPages(m.title, m.author, m.poster);
			if (n) pages.run(n, n, n, m.id, m.title);
			else db.prepare('UPDATE media SET pages_looked = 1 WHERE id = ? AND title = ?').run(m.id, m.title);
			if (n) filled++;
		} catch (e) {
			failed = e;
		}
	}
	if (failed && !filled) throw failed;
	return filled;
}

/** El que lees ahora: el último que has tocado */
export const currentBook = () => db.prepare("SELECT * FROM media WHERE kind = 'libro' AND status = 'current' ORDER BY updated_at DESC, id DESC LIMIT 1").get() as Media | undefined;

/** El hábito de leer, para «Hoy llevas 12 de tus 20 minutos» */
export function readingHabit() {
	const h = habitViews().find((x) => /\b(lectura|leer|libros?)\b/i.test(x.name));
	if (!h) return null;
	const minutes = h.kind === 'time' || (h.kind === 'count' && /^min/i.test(h.unit ?? ''));
	return { id: h.id, today: minutes ? Math.round(h.today ?? 0) : 0, goal: minutes ? h.goal : null, focus: h.kind === 'time', done: h.doneToday };
}

/** Lo que tienes hoy en el calendario, en minutos; null si no hay calendario o no contesta */
async function busyToday(today: string) {
	if (!integrations.google() || !google.isConnected()) return null;
	try {
		const events = await google.listEvents(today, today);
		return events
			.filter((e) => !e.allDay)
			.map((e) => {
				const [a, b] = [new Date(e.start), new Date(e.end)];
				const from = localParts(a).date < today ? '00:00' : hhmm(a);
				return busyOf(from, hhmm(b), localParts(b).date > today);
			});
	} catch {
		return null;
	}
}

const nowMinutes = () => {
	const p = localParts();
	return p.hour * 60 + p.minute;
};
const LENGTH = 120;

/** Las pelis pendientes que caben esta noche, la que más lleva esperando primero */
export async function tonight() {
	const films = listMedia().filter((m) => m.kind === 'peli' && m.status === 'pending').reverse();
	if (!films.length) return null;
	const busy = await busyToday(localParts().date);
	const now = nowMinutes();
	const list = films.map((m) => ({ id: m.id, title: m.title, author: m.author, poster: m.poster, minutes: m.minutes, since: localParts(new Date(m.created_at)).date, slot: movieSlot(m.minutes ?? LENGTH, busy ?? [], now) }));
	const fits = list.filter((x) => x.slot);
	return { calendar: !!busy, films: (fits.length ? fits : list).slice(0, 12) };
}

/** «Verla hoy»: la pone en el calendario en el primer hueco de la noche */
export async function planTonight(id: number): Promise<string> {
	const m = getMedia(id);
	if (!m || m.kind !== 'peli') throw new Error('Esa peli ya no está');
	const today = localParts().date;
	const busy = await busyToday(today);
	if (!busy) throw new Error('No llego a tu calendario ahora mismo');
	const slot = movieSlot(m.minutes ?? LENGTH, busy, nowMinutes());
	if (!slot) throw new Error('Esta noche ya no cabe');
	await google.createEvent({ title: `Peli: ${m.title}`, date: today, ...slot, calendarId: await google.resolveCalendar() });
	return slot.start;
}

/** Lo que enseña Objetivos › Libros y pelis: a un lado los libros, al otro las pelis y las series */
export async function ocioView() {
	const all = listMedia();
	const books = all.filter((m) => m.kind === 'libro');
	const screen = all.filter((m) => m.kind !== 'libro');
	const current = (list: Media[]) => list.filter((m) => m.status === 'current').sort((a, b) => b.updated_at - a.updated_at);
	const pending = (list: Media[]) => list.filter((m) => m.status === 'pending');
	const done = (list: Media[]) => list.filter((m) => m.status === 'done').sort((a, b) => b.finished_on!.localeCompare(a.finished_on!));
	const focus = feature('foco');
	return {
		reading: current(books),
		books: { pending: pending(books), done: done(books) },
		// Lo que estás viendo, delante de lo pendiente
		screen: { pending: [...current(screen), ...pending(screen)], done: done(screen) },
		year: localParts().date.slice(0, 4),
		habit: readingHabit(),
		tmdb: integrations.tmdb(),
		focus: focus ? { on: true, busy: !!focusView().active } : { on: false, busy: false },
		tonight: await tonight()
	};
}
