// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// El diario. Es lo más privado del dashboard:
// - Para leer o escribir hay que haber pasado la passkey hace poco en ESTA sesión (diaryOpen), aunque
//   ya hayas entrado. Se cierra al salir o a los 5 minutos sin usarlo.
// - Texto, nota y fotos se guardan cifrados con ENCRYPTION_KEY: una copia de la base de datos no se lee.
// - TARS no lo ve nunca: ni contexto, ni herramientas, ni resumen, avisos, búsqueda, Mac o /api/v1.
//   Solo lo importan sus propias rutas (lo comprueba diario-privado.test.ts).
import { randomBytes } from 'node:crypto';
import { error } from '@sveltejs/kit';
import { config } from './config';
import { db } from './db';
import { decrypt, encrypt } from './secret';
import { lookBack, parseDiary, type DiaryBody } from './objetivos-rules';
import { addDays, localParts } from '#lib/time.ts';

// ---- La cerradura ------------------------------------------------------------------------------
/** Sin usarlo se cierra a los 5 minutos; y usándolo, a la hora vuelve a pedir la passkey */
const IDLE = 5 * 60_000;
const MAX = 60 * 60_000;
// En memoria a propósito: si el servidor se reinicia, queda cerrado
const open = new Map<string, { last: number; since: number }>();

export function openDiary(session: string) {
	const now = Date.now();
	for (const [k, v] of open) if (now - v.last > IDLE) open.delete(k);
	open.set(session, { last: now, since: now });
}
export const closeDiary = (session: string) => void open.delete(session);

export function diaryOpen(session: string | undefined): boolean {
	if (config.demo) return true;
	const v = session ? open.get(session) : undefined;
	if (!v) return false;
	const now = Date.now();
	if (now - v.last > IDLE || now - v.since > MAX) {
		open.delete(session!);
		return false;
	}
	v.last = now;
	return true;
}
/** 423 si está cerrado. Va delante de todo lo que lea o escriba. */
export function requireOpen(locals: App.Locals) {
	if (!diaryOpen(locals.session?.id)) error(423, 'El diario está cerrado');
}

// ---- Entradas ----------------------------------------------------------------------------------
export type Entry = DiaryBody & { date: string };
type Row = { date: string; body: string };

/** Antes de las 5 de la mañana, lo que escribes es del día que acaba */
export function diaryToday(): string {
	const p = localParts();
	return p.hour < 5 ? addDays(p.date, -1) : p.date;
}

function read(r: Row): Entry {
	try {
		return { date: r.date, ...(JSON.parse(decrypt(r.body, `diario:${r.date}`)) as DiaryBody) };
	} catch {
		throw new Error('No puedo descifrar el diario: ENCRYPTION_KEY no es la misma con la que se escribió. Vuelve a poner la de antes en el .env.');
	}
}
export function getEntry(date: string): Entry | null {
	const r = db.prepare('SELECT date, body FROM diary WHERE date = ?').get(date) as Row | undefined;
	return r ? read(r) : null;
}
function write(date: string, b: DiaryBody) {
	const { text, score, photos } = b;
	if (!text && score === null && !photos.length) db.prepare('DELETE FROM diary WHERE date = ?').run(date);
	else db.prepare('INSERT INTO diary (date, body, updated_at) VALUES (?,?,?) ON CONFLICT(date) DO UPDATE SET body = excluded.body, updated_at = excluded.updated_at').run(date, encrypt(JSON.stringify({ text, score, photos }), `diario:${date}`), Date.now());
}

const REAL = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
export function checkDate(date: string): string {
	if (!REAL.test(date) || addDays(date, 0) !== date) throw new Error('Fecha no válida');
	if (date > localParts().date) throw new Error('Ese día aún no ha llegado');
	return date;
}

export function saveEntry(date: string, input: Record<string, unknown>) {
	checkDate(date);
	const b = parseDiary(input);
	const old = getEntry(date);
	const photos = old?.photos ?? [];
	// Vaciar un día escrito es borrarlo, y eso se pide aparte
	if (!b.text && b.score === null && !photos.length) throw new Error(old ? 'Para dejar el día en blanco, bórralo' : 'Escribe algo o pon una nota');
	write(date, { ...b, photos });
}
export function deleteEntry(date: string) {
	db.transaction(() => {
		db.prepare('DELETE FROM diary_photos WHERE date = ?').run(date);
		db.prepare('DELETE FROM diary WHERE date = ?').run(date);
	})();
}

// ---- Fotos -------------------------------------------------------------------------------------
const PHOTOS = 6;
export function addPhoto(date: string, jpeg: Buffer): string {
	checkDate(date);
	const e = getEntry(date) ?? { text: '', score: null, photos: [] };
	if (e.photos.length >= PHOTOS) throw new Error(`Como mucho, ${PHOTOS} fotos al día`);
	const id = randomBytes(12).toString('hex');
	db.transaction(() => {
		db.prepare('INSERT INTO diary_photos (id, date, data, created_at) VALUES (?,?,?,?)').run(id, date, encrypt(jpeg.toString('base64'), `diario-foto:${id}`), Date.now());
		write(date, { text: e.text, score: e.score, photos: [...e.photos, id] });
	})();
	return id;
}
export function readPhoto(id: string): Buffer | null {
	const r = db.prepare('SELECT data FROM diary_photos WHERE id = ?').get(id) as { data: string } | undefined;
	return r ? Buffer.from(decrypt(r.data, `diario-foto:${id}`), 'base64') : null;
}
export function deletePhoto(id: string) {
	const r = db.prepare('SELECT date FROM diary_photos WHERE id = ?').get(id) as { date: string } | undefined;
	if (!r) return;
	const e = getEntry(r.date);
	db.transaction(() => {
		db.prepare('DELETE FROM diary_photos WHERE id = ?').run(id);
		if (e) write(r.date, { ...e, photos: e.photos.filter((x) => x !== id) });
	})();
}

// ---- Lo que enseña la página ---------------------------------------------------------------------
/** Un año entero: cabe de sobra (una frase al día) y así cambiar de mes no espera a nadie */
export function diaryView(year: number) {
	const today = diaryToday();
	const entries = (db.prepare('SELECT date, body FROM diary WHERE date BETWEEN ? AND ? ORDER BY date DESC').all(`${year}-01-01`, `${year}-12-31`) as Row[]).map(read);
	const has = db.prepare('SELECT 1 FROM diary WHERE date = ?');
	const back = lookBack(today, (d) => !!has.get(d));
	const first = (db.prepare('SELECT MIN(date) AS d FROM diary').get() as { d: string | null }).d;
	return {
		today,
		year,
		firstYear: Number((first ?? today).slice(0, 4)),
		entries,
		current: getEntry(today),
		yesterday: getEntry(addDays(today, -1))?.score ?? null,
		back: back && { ...back, entry: getEntry(back.date)! }
	};
}
export type DiaryView = ReturnType<typeof diaryView>;
