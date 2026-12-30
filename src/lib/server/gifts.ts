// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Regalos: personas, ideas con enlace (y su vista previa), y las ocasiones que se acercan.
// Es privado: no va al contexto de las IAs ni al altavoz de casa (solo si se pregunta, y por escrito).
import { db } from './db';
import { daysBetween, localParts } from '#lib/time.ts';
import { GIFT_STATUSES, type Gift, type GiftEvent, type GiftOccasion, type GiftPerson, type GiftStatus } from '#lib/gifts.ts';

export type { Gift, GiftEvent, GiftPerson, GiftStatus, GiftOccasion };

const clean = (v: unknown, max: number) => {
	const t = String(v ?? '').trim().slice(0, max);
	return t || null;
};

function normLink(v: unknown): string | null {
	const t = clean(v, 2000);
	if (!t) return null;
	try {
		const u = new URL(/^https?:\/\//i.test(t) ? t : `https://${t}`);
		if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
		return u.toString();
	} catch {
		throw new Error('Ese enlace no es válido');
	}
}

function normPrice(v: unknown): number | null {
	if (v === null || v === undefined || v === '') return null;
	const n = Number(String(v).replace(/[^\d,.-]/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'));
	return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null;
}

/** «MM-DD» (de «26/10», «10-26» o una fecha entera «2001-10-26») */
function normBirthday(v: unknown): string | null {
	const t = clean(v, 20);
	if (!t) return null;
	const iso = t.match(/^(?:\d{4}-)?(\d{1,2})-(\d{1,2})$/);
	const es = t.match(/^(\d{1,2})\/(\d{1,2})(?:\/\d{2,4})?$/);
	let mm: number;
	let dd: number;
	if (iso) [mm, dd] = [Number(iso[1]), Number(iso[2])];
	else if (es) [dd, mm] = [Number(es[1]), Number(es[2])];
	else throw new Error('El cumpleaños, como día/mes (p. ej. 26/10)');
	if (mm < 1 || mm > 12 || dd < 1 || dd > 31) throw new Error('Esa fecha no existe');
	return `${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
}

// ---- Personas --------------------------------------------------------------------------

export const listPeople = () => db.prepare('SELECT * FROM gift_people ORDER BY name COLLATE NOCASE').all() as GiftPerson[];
export const getPerson = (id: number) => db.prepare('SELECT * FROM gift_people WHERE id = ?').get(id) as GiftPerson | undefined;

export function findPerson(name: string): GiftPerson | undefined {
	const n = name.trim().toLowerCase();
	return listPeople().find((p) => p.name.toLowerCase() === n) ?? listPeople().find((p) => p.name.toLowerCase().split(/\s+/)[0] === n.split(/\s+/)[0]);
}

export function addPerson(input: { name?: unknown; notes?: unknown; birthday?: unknown }): GiftPerson {
	const name = clean(input.name, 80);
	if (!name) throw new Error('¿Para quién?');
	const dup = listPeople().find((p) => p.name.toLowerCase() === name.toLowerCase());
	if (dup) return dup;
	const r = db.prepare('INSERT INTO gift_people (name, notes, birthday, created_at) VALUES (?,?,?,?)').run(name, clean(input.notes, 2000), normBirthday(input.birthday), Date.now());
	return getPerson(Number(r.lastInsertRowid))!;
}

export function updatePerson(id: number, input: { name?: unknown; notes?: unknown; birthday?: unknown }): GiftPerson {
	const p = getPerson(id);
	if (!p) throw new Error('Esa persona ya no está');
	const name = input.name !== undefined ? clean(input.name, 80) : p.name;
	if (!name) throw new Error('Ponle nombre');
	db.prepare('UPDATE gift_people SET name = ?, notes = ?, birthday = ? WHERE id = ?').run(
		name,
		input.notes !== undefined ? clean(input.notes, 2000) : p.notes,
		input.birthday !== undefined ? normBirthday(input.birthday) : p.birthday,
		id
	);
	return getPerson(id)!;
}

/** Borra la persona; sus ideas se quedan, sin persona */
export const deletePerson = (id: number) => {
	db.prepare('UPDATE gifts SET person_id = NULL WHERE person_id = ?').run(id);
	db.prepare('DELETE FROM gift_people WHERE id = ?').run(id);
};

// ---- Fechas que apuntas tú (santos, aniversarios, algo especial) -------------------------

export const listEvents = () => db.prepare('SELECT * FROM gift_events ORDER BY substr(date, -5), name COLLATE NOCASE').all() as GiftEvent[];
const getEvent = (id: number) => db.prepare('SELECT * FROM gift_events WHERE id = ?').get(id) as GiftEvent | undefined;

/** «MM-DD» si se repite cada año; «AAAA-MM-DD» si es una sola vez (acepta «26/10», «26/10/2027» y «2027-10-26») */
export function normEventDate(v: unknown, yearly: boolean): string {
	const t = clean(v, 20);
	if (!t) throw new Error('¿Qué día es?');
	const iso = t.match(/^(?:(\d{4})-)?(\d{1,2})-(\d{1,2})$/);
	const es = t.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?$/);
	let y: number | null, m: number, d: number;
	if (iso) [y, m, d] = [iso[1] ? Number(iso[1]) : null, Number(iso[2]), Number(iso[3])];
	else if (es) [d, m, y] = [Number(es[1]), Number(es[2]), es[3] ? Number(es[3].length === 2 ? `20${es[3]}` : es[3]) : null];
	else throw new Error('La fecha, como día/mes (p. ej. 19/3)');
	const probe = new Date(Date.UTC(y ?? 2000, m - 1, d));
	if (m < 1 || m > 12 || probe.getUTCMonth() !== m - 1) throw new Error('Esa fecha no existe');
	const md = `${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
	if (yearly) return md;
	// Una sola vez: sin año, la próxima vez que caiga
	const today = localParts().date;
	const full = y ? `${y}-${md}` : nextDate(md, today);
	if (full < today) throw new Error('Esa fecha ya ha pasado');
	return full;
}

export function addEvent(input: { name?: unknown; date?: unknown; yearly?: unknown; person_id?: unknown }): GiftEvent {
	const name = clean(input.name, 60);
	if (!name) throw new Error('Ponle nombre (p. ej. «Santo de mamá»)');
	const person = input.person_id == null || input.person_id === '' ? null : Number(input.person_id);
	if (person != null && !getPerson(person)) throw new Error('Esa persona ya no está');
	const r = db.prepare('INSERT INTO gift_events (name, date, person_id, created_at) VALUES (?,?,?,?)').run(name, normEventDate(input.date, input.yearly !== false), person, Date.now());
	return getEvent(Number(r.lastInsertRowid))!;
}

export function updateEvent(id: number, input: { name?: unknown; date?: unknown; yearly?: unknown; person_id?: unknown }): GiftEvent {
	const e = getEvent(id);
	if (!e) throw new Error('Esa fecha ya no está');
	const name = input.name !== undefined ? clean(input.name, 60) : e.name;
	if (!name) throw new Error('Ponle nombre');
	const yearly = input.yearly !== undefined ? input.yearly !== false : e.date.length === 5;
	const date = input.date !== undefined || input.yearly !== undefined ? normEventDate(input.date ?? e.date, yearly) : e.date;
	const person = input.person_id === undefined ? e.person_id : input.person_id == null || input.person_id === '' ? null : Number(input.person_id);
	if (person != null && !getPerson(person)) throw new Error('Esa persona ya no está');
	db.prepare('UPDATE gift_events SET name = ?, date = ?, person_id = ? WHERE id = ?').run(name, date, person, id);
	return getEvent(id)!;
}

export const deleteEvent = (id: number) => db.prepare('DELETE FROM gift_events WHERE id = ?').run(id);

/** Borra las de una sola vez que ya pasaron hace más de un mes */
function sweepEvents(today: string) {
	for (const e of listEvents()) if (e.date.length === 10 && daysBetween(e.date, today) > 30) deleteEvent(e.id);
}

// ---- Regalos ---------------------------------------------------------------------------

export const listGifts = () => db.prepare('SELECT * FROM gifts ORDER BY updated_at DESC').all() as Gift[];
export const getGift = (id: number) => db.prepare('SELECT * FROM gifts WHERE id = ?').get(id) as Gift | undefined;

/** La foto: una URL de la tienda o una subida aquí (/api/gifts/image/…) */
function normImage(v: unknown): string | null {
	const t = clean(v, 2000);
	if (!t) return null;
	if (/^\/api\/gifts\/image\/[a-f0-9]{24}\.(jpg|png|webp|gif|avif)$/.test(t)) return t;
	return normLink(t);
}

type GiftInput = { person_id?: unknown; title?: unknown; link?: unknown; image?: unknown; price?: unknown; notes?: unknown; occasion?: unknown; status?: unknown };

function personId(v: unknown): number | null {
	if (v === null || v === undefined || v === '') return null;
	const id = Number(v);
	if (!getPerson(id)) throw new Error('Esa persona no existe');
	return id;
}

function status(v: unknown): GiftStatus {
	const s = String(v ?? 'idea') as GiftStatus;
	if (!GIFT_STATUSES.includes(s)) throw new Error('Estado no válido');
	return s;
}

export function addGift(input: GiftInput): Gift {
	const link = normLink(input.link);
	const title = clean(input.title, 200) ?? (link ? new URL(link).hostname.replace(/^www\./, '') : null);
	if (!title) throw new Error('¿Qué regalo?');
	const now = Date.now();
	const r = db
		.prepare('INSERT INTO gifts (person_id, title, link, image, price, notes, occasion, status, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
		.run(personId(input.person_id), title, link, normImage(input.image), normPrice(input.price), clean(input.notes, 2000), clean(input.occasion, 60), status(input.status), now, now);
	return getGift(Number(r.lastInsertRowid))!;
}

export function updateGift(id: number, input: GiftInput): Gift {
	const g = getGift(id);
	if (!g) throw new Error('Ese regalo ya no está');
	const v = {
		person_id: input.person_id !== undefined ? personId(input.person_id) : g.person_id,
		title: input.title !== undefined ? clean(input.title, 200) : g.title,
		link: input.link !== undefined ? normLink(input.link) : g.link,
		image: input.image !== undefined ? normImage(input.image) : g.image,
		price: input.price !== undefined ? normPrice(input.price) : g.price,
		notes: input.notes !== undefined ? clean(input.notes, 2000) : g.notes,
		occasion: input.occasion !== undefined ? clean(input.occasion, 60) : g.occasion,
		status: input.status !== undefined ? status(input.status) : g.status
	};
	if (!v.title) throw new Error('Ponle nombre');
	db.prepare('UPDATE gifts SET person_id=?, title=?, link=?, image=?, price=?, notes=?, occasion=?, status=?, updated_at=? WHERE id=?').run(
		v.person_id,
		v.title,
		v.link,
		v.image,
		v.price,
		v.notes,
		v.occasion,
		v.status,
		Date.now(),
		id
	);
	return getGift(id)!;
}

export function deleteGift(id: number): Gift | null {
	const g = getGift(id) ?? null;
	db.prepare('DELETE FROM gifts WHERE id = ?').run(id);
	return g;
}

export function restoreGift(g: Gift) {
	db.prepare('INSERT OR REPLACE INTO gifts (id, person_id, title, link, image, price, notes, occasion, status, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)').run(
		g.id,
		g.person_id && getPerson(g.person_id) ? g.person_id : null,
		g.title,
		g.link,
		g.image,
		g.price,
		g.notes,
		g.occasion,
		g.status,
		g.created_at,
		g.updated_at
	);
}

// ---- Ocasiones -------------------------------------------------------------------------

const FIXED: Record<string, string> = { Navidad: '12-25', Reyes: '01-06', 'San Valentín': '02-14' };

/** La próxima vez que cae un «MM-DD» desde hoy */
function nextDate(md: string, today: string): string {
	const y = Number(today.slice(0, 4));
	const d = `${y}-${md}`;
	return d >= today ? d : `${y + 1}-${md}`;
}

/** Lo que se acerca (en `within` días): Navidad, Reyes, San Valentín y los cumpleaños, con cómo vas */
export function upcomingOccasions(within = 60): GiftOccasion[] {
	const today = localParts().date;
	const gifts = listGifts().filter((g) => g.status !== 'descartado');
	const people = listPeople();
	const out: GiftOccasion[] = [];
	const add = (key: string, label: string, date: string, mine: Gift[], persons: number, eventId?: number) => {
		const days = daysBetween(today, date);
		if (days < 0 || days > within) return;
		const live = mine.filter((g) => g.status !== 'regalado' || daysBetween(today, date) < 30);
		out.push({
			key,
			label,
			date,
			days,
			people: persons,
			ideas: live.filter((g) => g.status === 'idea').length,
			bought: live.filter((g) => g.status === 'comprado' || g.status === 'regalado').length,
			budget: Math.round(live.reduce((n, g) => n + (g.price ?? 0), 0) * 100) / 100,
			...(eventId ? { eventId } : {})
		});
	};
	for (const [name, md] of Object.entries(FIXED)) {
		const mine = gifts.filter((g) => g.occasion === name);
		const date = nextDate(md, today);
		// Navidad y Reyes salen siempre que se acercan; San Valentín, solo si hay algo apuntado
		if (name === 'San Valentín' && !mine.length) continue;
		add(name, name, date, mine, new Set(mine.map((g) => g.person_id).filter(Boolean)).size);
	}
	for (const p of people) {
		if (!p.birthday) continue;
		const mine = gifts.filter((g) => g.person_id === p.id && (g.occasion === 'Cumpleaños' || !g.occasion));
		add(`cumple-${p.id}`, `Cumpleaños de ${p.name}`, nextDate(p.birthday, today), mine, 1);
	}
	// Las tuyas: cuentan los regalos con esa ocasión (y, si la fecha es de alguien, solo los suyos)
	sweepEvents(today);
	for (const e of listEvents()) {
		const n = e.name.toLowerCase();
		const mine = gifts.filter((g) => g.occasion?.toLowerCase() === n && (e.person_id == null || g.person_id === e.person_id));
		const date = e.date.length === 5 ? nextDate(e.date, today) : e.date;
		add(`ev-${e.id}`, e.name, date, mine, e.person_id ? 1 : new Set(mine.map((g) => g.person_id).filter(Boolean)).size, e.id);
	}
	return out.sort((a, b) => a.days - b.days);
}

// ---- Vista previa de un enlace (título, imagen y precio de la tienda) -------------------

const decode = (s: string) =>
	s
		.replace(/&amp;/g, '&')
		.replace(/&quot;/g, '"')
		.replace(/&#39;|&apos;/g, "'")
		.replace(/&lt;/g, '<')
		.replace(/&gt;/g, '>')
		.replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
		.trim();

function meta(html: string, ...names: string[]): string | null {
	for (const n of names) {
		const re = new RegExp(`<meta[^>]+(?:property|name|itemprop)=["']${n.replace(/[.:]/g, '\\$&')}["'][^>]*>`, 'i');
		const tag = html.match(re)?.[0];
		const c = tag?.match(/content=["']([^"']*)["']/i)?.[1];
		if (c) return decode(c);
	}
	return null;
}

/** Bloquea direcciones de la red de casa (que nadie use la vista previa para mirar dentro) */
function privateHost(h: string): boolean {
	return /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|0\.|\[?::1\]?|\[?f[cd]|.*\.local$|.*\.lan$|.*\.internal$)/i.test(h) || !h.includes('.');
}

export async function linkPreview(url: string): Promise<{ title: string | null; image: string | null; price: number | null; site: string }> {
	const link = normLink(url);
	if (!link) throw new Error('Falta el enlace');
	const u = new URL(link);
	if (privateHost(u.hostname)) throw new Error('Ese enlace no es de una tienda');
	const site = u.hostname.replace(/^www\./, '');
	// Sin poder acabar en la red de casa, ni con redirecciones ni con trucos de DNS (auditoría M1)
	const { fetchPublic } = await import('./netguard');
	const res = await fetchPublic(link, {
		headers: { 'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15', 'accept-language': 'es-ES,es;q=0.9' },
		signal: AbortSignal.timeout(8000)
	});
	if (!res.ok || !(res.headers.get('content-type') ?? '').includes('html')) return { title: null, image: null, price: null, site };
	// Solo la cabecera (las tiendas mandan páginas enormes)
	const reader = res.body?.getReader();
	let html = '';
	if (reader) {
		const dec = new TextDecoder();
		while (html.length < 400_000) {
			const { done, value } = await reader.read();
			if (done) break;
			html += dec.decode(value, { stream: true });
			if (/<\/head>/i.test(html) && html.length > 60_000) break;
		}
		reader.cancel().catch(() => {});
	}
	const title = meta(html, 'og:title', 'twitter:title') ?? (html.match(/<title[^>]*>([^<]{1,300})<\/title>/i)?.[1] ? decode(html.match(/<title[^>]*>([^<]{1,300})<\/title>/i)![1]) : null);
	let image = meta(html, 'og:image', 'og:image:secure_url', 'twitter:image');
	if (image && !/^https?:/i.test(image)) image = new URL(image, link).toString();
	let price = normPrice(meta(html, 'product:price:amount', 'og:price:amount', 'price'));
	if (price === null) {
		const ld = html.match(/"price"\s*:\s*"?([\d.,]+)"?/);
		if (ld) price = normPrice(ld[1]);
	}
	return { title: title?.slice(0, 200) ?? null, image, price, site };
}
