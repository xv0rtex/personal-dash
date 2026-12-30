// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// De lo que contestan Apple Books y Open Library a lo que guarda el dashboard (con pruebas en book-rules.test.ts)
export type AppleBook = { trackId?: number; trackName?: string; artistName?: string; artworkUrl100?: string };
type OpenEdition = { title?: string; cover_i?: number };
export type OpenBook = { key?: string; title?: string; author_name?: string[]; cover_i?: number; number_of_pages_median?: number; editions?: { docs?: OpenEdition[] } };
export type Book = { title: string; original: string | null; author: string | null; poster: string };

// La portada se guarda como «apple:is1-ssl/Publication126/…/x.jpg» u «ol:12345»: con eso se arma la
// dirección, siempre en su servidor de imágenes.
const APPLE = /^apple:(is\d(?:-ssl)?)\/((?:[A-Za-z0-9_~%-][A-Za-z0-9._~%-]*\/)+[A-Za-z0-9_~%-][A-Za-z0-9._~%-]*)$/;
const OPEN = /^ol:([1-9]\d{0,11})$/;

export const isBookCover = (v: unknown): v is string => typeof v === 'string' && v.length <= 400 && (OPEN.test(v) || (APPLE.test(v) && !/%2e|%2f|%5c/i.test(v)));

/** Tu foto: «foto:<libro>:<cuándo>», así al cambiarla cambia también la dirección */
export const ownCover = (v: unknown): number | null => Number((typeof v === 'string' && v.match(/^foto:(\d{1,12}):\d{1,16}$/)?.[1]) || 0) || null;

export function bookCoverUrl(file: string, small: boolean, bases: { apple: string; open: string }): string {
	if (!isBookCover(file)) throw new Error('Portada no válida');
	const open = file.match(OPEN);
	if (open) return `${bases.open}/b/id/${open[1]}-${small ? 'M' : 'L'}.jpg?default=false`;
	const [, host, path] = file.match(APPLE)!;
	return `${bases.apple.replace('{host}', host)}/image/thumb/${path}/${small ? '160x240' : '600x900'}bb.jpg`;
}

/** «Dune (Las crónicas de Dune 1)», «Dune / Dune» y «Dune [Tapa blanda] Herbert, Frank» → «Dune» */
export const cleanTitle = (s: string) =>
	s
		.replace(/(\S)\s*\[.*$/, '$1')
		.replace(/(\S)\s*\/\s*\D.*$/, '$1')
		.replace(/(\s*\([^()]*\))+\s*$/, '')
		.trim() || s.trim();

function fromApple(b: AppleBook): Book[] {
	const m = b.artworkUrl100?.match(/^https:\/\/(is\d(?:-ssl)?)\.mzstatic\.com\/image\/thumb\/(.+)\/[^/]+$/);
	const poster = m && `apple:${m[1]}/${m[2]}`;
	if (!b.trackName || !isBookCover(poster)) return [];
	return [{ title: cleanTitle(b.trackName).slice(0, 160), original: null, author: b.artistName?.trim().slice(0, 120) || null, poster }];
}

function fromOpen(b: OpenBook): Book[] {
	// Mejor la edición que ha encontrado (en español, si la hay) que la portada general de la obra
	const ed = b.editions?.docs?.find((d) => d.cover_i && d.cover_i > 0);
	const poster = `ol:${ed?.cover_i ?? b.cover_i}`;
	const title = ed?.title ?? b.title;
	if (!title || !isBookCover(poster)) return [];
	return [{ title: cleanTitle(title).slice(0, 160), original: b.title && b.title !== title ? b.title : null, author: b.author_name?.slice(0, 2).join(', ').slice(0, 120) || null, poster }];
}

const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/[^\p{L}\p{N}]+/gu, '');
const words = (s: string): string[] => s.toLowerCase().normalize('NFD').replace(/\p{M}+/gu, '').match(/[\p{L}\p{N}]{2,}/gu) ?? [];

/** 2: se llama igual; 1: igual pero con subtítulo («Sapiens. De animales a dioses»); 0: otro */
function match(b: Book, title: string): 0 | 1 | 2 {
	const t = fold(title);
	const names = b.original ? [b.title, b.original] : [b.title];
	if (names.some((n) => fold(n) === t)) return 2;
	return names.some((n) => fold(n.split(/[:.–—]|\s-\s/)[0]) === t) ? 1 : 0;
}

/** «Liu Cixin» y «Cixin Liu» son la misma persona; Frank y Brian Herbert, no */
function sameAuthor(a: string, b: string) {
	// Open Library da algunos en su alfabeto (刘慈欣): no se pueden comparar, así que manda el título
	if (/\p{Script=Latin}/u.test(a) !== /\p{Script=Latin}/u.test(b)) return true;
	const [short, long] = [words(a), words(b)].sort((x, y) => x.length - y.length);
	return short.length > 0 && short.every((w) => long.includes(w));
}

/** Apple llama al archivo por su ISBN, y los de España empiezan por 978-84 (los que hay en inglés, no) */
const spanish = (b: Book) => /\/97884\d{8}\b/.test(b.poster);

/** Aún lo estás escribiendo: «la sombra del vien» */
const starts = (b: Book, q: string) => fold(q).length > 0 && [b.title, b.original ?? ''].some((n) => fold(n).startsWith(fold(q)));

/** Todo junto, sin portadas repetidas: delante los que se llaman como lo buscado y, de ellos, los editados en España */
export function mergeBooks(query: string, apple: AppleBook[], open: OpenBook[]): Book[] {
	const seen = new Set<string>();
	return [...apple.flatMap(fromApple), ...open.flatMap(fromOpen)]
		.filter((b) => !seen.has(b.poster) && seen.add(b.poster))
		.map((b) => ({ b, m: (match(b, query) || (starts(b, query) ? 0.8 : 0)) + (spanish(b) ? 0.5 : 0) }))
		.sort((x, y) => y.m - x.m)
		.slice(0, 12)
		.map((x) => x.b);
}

/** El libro seguro, para ponerle la portada sin preguntar: mismo título y, si se sabe, mismo autor */
export function bestBook(books: Book[], title: string, author?: string | null): Book | null {
	const ok = books.filter((b) => !author || (b.author && sameAuthor(b.author, author)));
	const wanted = cleanTitle(title);
	return ok.find((b) => match(b, wanted) === 2) ?? ok.find((b) => match(b, wanted) === 1) ?? null;
}

export type Edition = { title?: string; number_of_pages?: number; covers?: number[]; isbn_13?: string[]; languages?: { key?: string }[] };

const coverId = (poster?: string | null) => Number(poster?.match(OPEN)?.[1]) || 0;

/** La obra de Open Library que es este libro: la de la portada elegida o la que se llama igual */
export function bestWork(docs: OpenBook[], title: string, author?: string | null, poster?: string | null): OpenBook | null {
	const id = coverId(poster);
	const byCover = id ? docs.find((d) => d.cover_i === id || d.editions?.docs?.some((e) => e.cover_i === id)) : undefined;
	if (byCover) return byCover;
	const wanted = cleanTitle(title);
	const level = (d: OpenBook) => Math.max(0, ...[d.title, ...(d.editions?.docs ?? []).map((e) => e.title)].map((t) => (t ? match({ title: cleanTitle(t), original: null, author: null, poster: '' }, wanted) : 0)));
	const ok = docs.filter((d) => !author || (d.author_name?.length && sameAuthor(d.author_name.join(' '), author)));
	return ok.find((d) => level(d) === 2) ?? ok.find((d) => level(d) === 1) ?? null;
}

const OTHER = /gr[aá]fic|c[oó]mic|estuche|resumen|adaptaci/i;
/**
 * Las páginas, por orden: las de la edición de esa portada, las habituales en España, en español o en
 * cualquier idioma. Hay fichas con el número mal, así que una edición que se aleja mucho no cuenta.
 */
export function pagesOf(editions: Edition[], title: string, poster?: string | null, median?: number): number | null {
	const t = fold(cleanTitle(title));
	const ok = (n?: number): n is number => !!n && n >= 20 && n <= 5000;
	const same = editions.filter((e) => {
		const own = fold(cleanTitle(e.title ?? ''));
		return ok(e.number_of_pages) && e.languages?.some((l) => l.key === '/languages/spa') && own.length > 2 && (own.includes(t) || t.includes(own)) && (OTHER.test(title) || !OTHER.test(e.title ?? ''));
	});
	const here = same.filter((e) => e.isbn_13?.some((i) => i.startsWith('97884')));
	const list = (here.length ? here : same).map((e) => e.number_of_pages!).sort((a, b) => a - b);
	const usual = list[(list.length - 1) >> 1] ?? (ok(median) ? Math.round(median) : null);
	const id = coverId(poster);
	const exact = id ? editions.find((e) => e.covers?.includes(id))?.number_of_pages : undefined;
	return ok(exact) && (!usual || Math.abs(exact - usual) <= usual * 0.45) ? exact : usual;
}
