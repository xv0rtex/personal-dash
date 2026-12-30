// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Portadas de libros: Apple Books (tienda de España) y Open Library. Gratis y sin clave.
// Solo les llega el título que escribes y, si el libro ya lo tenía, su autor.
import { cached, fetchJson } from '../cache';
import { bestBook, bestWork, bookCoverUrl, mergeBooks, pagesOf, type AppleBook, type Book, type Edition, type OpenBook } from '../book-rules';

const APPLE = process.env.APPLE_BOOKS_BASE || 'https://itunes.apple.com';
const OPEN = process.env.OPENLIBRARY_BASE || 'https://openlibrary.org';
const IMAGES = { apple: process.env.APPLE_IMAGE_BASE || 'https://{host}.mzstatic.com', open: process.env.OPENLIBRARY_IMAGE_BASE || 'https://covers.openlibrary.org' };
const DAY = 86_400_000;

const clean = (s: string) => s.trim().replace(/\s+/g, ' ').slice(0, 160);

// Apple corta (403) si le llegan varias a la vez: de una en una, y si dice que no, otra vez al rato
let line: Promise<unknown> = Promise.resolve();
function inLine<T>(fn: () => Promise<T>): Promise<T> {
	const again = () => fn().catch((e) => (/^(403|429)/.test(String(e?.message)) ? new Promise((r) => setTimeout(r, 1200)).then(fn) : Promise.reject(e)));
	const p = line.then(again);
	line = p.catch(() => {}).then(() => new Promise((r) => setTimeout(r, 300)));
	return p;
}

function ask<T>(name: string, key: string, url: string): Promise<T> {
	const get = () => fetchJson<T>(url, { headers: { accept: 'application/json' }, timeoutMs: 8000 });
	return cached(`books:${name}:${key}`, DAY, name === 'apple' ? () => inLine(get) : get).catch((e) => {
		console.error('[libros]', name, e instanceof Error ? e.message.slice(0, 80) : e);
		throw e;
	});
}

// La última palabra puede estar a medias: Open Library lo entiende con un asterisco
const askOpen = (q: string, partial: boolean) =>
	ask<{ docs?: OpenBook[] }>('openlibrary', `${q.toLowerCase()}${partial ? '*' : ''}`, `${OPEN}/search.json?${new URLSearchParams({ q: partial && /[\p{L}\p{N}]{3}$/u.test(q) ? `${q}*` : q, lang: 'es', limit: '10', fields: 'key,title,author_name,cover_i,number_of_pages_median,editions,editions.title,editions.cover_i' })}`);

const sources = (q: string, partial: boolean) =>
	Promise.allSettled([ask<{ results?: AppleBook[] }>('apple', q.toLowerCase(), `${APPLE}/search?${new URLSearchParams({ term: q, media: 'ebook', entity: 'ebook', country: 'es', limit: '12' })}`), askOpen(q, partial)]);

async function look(title: string, author = '', partial = false): Promise<{ books: Book[]; whole: boolean }> {
	const q = clean(title);
	if (q.length < 2) return { books: [], whole: true };
	const [a, o] = await sources(clean(`${q} ${author}`), partial);
	if (a.status === 'rejected' && o.status === 'rejected') throw new Error('No llego a las portadas de libros ahora mismo');
	return {
		books: mergeBooks(q, a.status === 'fulfilled' ? (a.value.results ?? []) : [], o.status === 'fulfilled' ? (o.value.docs ?? []) : []),
		whole: a.status === 'fulfilled' && o.status === 'fulfilled'
	};
}

/** Los que se parecen a lo que escribes, con su portada. Basta con que conteste una de las dos webs. */
export const searchBooks = async (title: string) => (await look(title, '', true)).books;

/** El libro seguro o null si no está. Si una web no ha contestado y no aparece, falla: así se busca otro día. */
export async function findBook(title: string, author?: string | null): Promise<Book | null> {
	const { books, whole } = await look(title, author ?? '');
	const best = bestBook(books, title, author);
	if (!best && !whole) throw new Error('No llego a todas las portadas de libros ahora mismo');
	return best;
}

/** Sus páginas, de las ediciones que conoce Open Library (Apple no las da). null si no está; si no contesta, falla. */
export async function findPages(title: string, author?: string | null, poster?: string | null): Promise<number | null> {
	const q = clean(title);
	if (q.length < 2) return null;
	const { docs = [] } = await askOpen(clean(`${q} ${author?.split(/[,&]/)[0] ?? ''}`), false);
	const work = bestWork(docs, q, author, poster);
	const key = work?.key?.match(/^\/works\/(OL\d+W)$/)?.[1];
	if (!work || !key) return null;
	const { entries = [] } = await ask<{ entries?: Edition[] }>('ediciones', key, `${OPEN}/works/${key}/editions.json?limit=500`);
	return pagesOf(entries, q, poster, work.number_of_pages_median);
}

export async function fetchBookCover(file: string, small: boolean): Promise<{ type: string; data: ArrayBuffer }> {
	const r = await fetch(bookCoverUrl(file, small, IMAGES), { signal: AbortSignal.timeout(12_000) });
	const type = r.headers.get('content-type')?.split(';')[0] ?? '';
	if (!r.ok || !/^image\/(jpeg|png|webp)$/.test(type)) throw new Error('Esa portada ya no está');
	return { type, data: await r.arrayBuffer() };
}
