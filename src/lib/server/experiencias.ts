// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Experiencias: lo que quieres hacer algún día, lo que ya tiene fecha (también en Google Calendar)
// y lo hecho, con su foto.
import { db } from './db';
import * as google from './integrations/google';
import { calendarReady } from './habit-plan';
import { isDate, str } from './http';
import { localParts } from '#lib/time.ts';

export type Experience = {
	id: number;
	title: string;
	note: string | null;
	kind: string | null;
	date: string | null;
	end_date: string | null;
	done_on: string | null;
	calendar_id: string | null;
	event_id: string | null;
	created_at: number;
};
export type ExperienceView = Experience & { photo: number | null };

const SELECT = 'SELECT e.*, p.created_at AS photo FROM experiences e LEFT JOIN experience_photos p ON p.experience_id = e.id';
export const getExperience = (id: number) => db.prepare(`${SELECT} WHERE e.id = ?`).get(id) as ExperienceView | undefined;
export const listExperiences = () => db.prepare(`${SELECT} ORDER BY e.created_at DESC, e.id DESC`).all() as ExperienceView[];

function parse(i: Record<string, unknown>, old?: Experience) {
	const has = (k: string) => i[k] !== undefined;
	const title = has('title') ? str(i.title, 160) : (old?.title ?? '');
	if (!title) throw new Error('Falta qué quieres hacer');
	const day = (k: 'date' | 'end_date' | 'done_on') => {
		if (!has(k)) return old?.[k] ?? null;
		if (!i[k]) return null;
		if (!isDate(i[k])) throw new Error('Fecha no válida');
		return i[k];
	};
	const date = day('date');
	let end_date = date ? day('end_date') : null;
	if (end_date && has('date') && !has('end_date') && end_date < date!) end_date = null;
	if (end_date && end_date < date!) throw new Error('Acaba antes de empezar');
	return {
		title,
		note: has('note') ? str(i.note, 500) || null : (old?.note ?? null),
		kind: has('kind') ? str(i.kind, 30) || null : (old?.kind ?? null),
		date,
		end_date: end_date === date ? null : end_date,
		done_on: day('done_on')
	};
}

/**
 * Deja el calendario como la experiencia: crea, cambia o quita su evento. Si Google falla, la
 * experiencia se guarda igual y se dice. Lo hecho no toca el evento: ya pasó.
 */
async function sync(id: number, before?: Experience): Promise<string | null> {
	const e = getExperience(id)!;
	if (e.done_on || !calendarReady()) return null;
	const same = before && before.title === e.title && before.date === e.date && before.end_date === e.end_date && before.note === e.note;
	if (same && (e.event_id || !e.date)) return null;
	const link = db.prepare('UPDATE experiences SET calendar_id = ?, event_id = ? WHERE id = ?');
	try {
		if (!e.date) {
			if (e.event_id) await google.deleteEvent(e.calendar_id!, e.event_id);
			link.run(null, null, id);
			return null;
		}
		const input = { title: e.title, date: e.date, endDate: e.end_date ?? undefined, description: e.note ?? '' };
		if (e.event_id) await google.updateEvent(e.calendar_id!, e.event_id, input);
		else {
			const r = await google.createEvent({ ...input, calendarId: await google.resolveCalendar() });
			link.run(r.calendarId, r.id, id);
		}
		return null;
	} catch (err) {
		console.error('[experiencias]', err instanceof Error ? err.message : err);
		return 'Guardado, pero no he podido cambiarlo en tu calendario';
	}
}

export async function addExperience(i: Record<string, unknown>) {
	const e = parse(i);
	const r = db.prepare('INSERT INTO experiences (title, note, kind, date, end_date, done_on, created_at) VALUES (?,?,?,?,?,?,?)').run(e.title, e.note, e.kind, e.date, e.end_date, e.done_on, Date.now());
	const id = Number(r.lastInsertRowid);
	const warning = await sync(id);
	return { experience: getExperience(id)!, warning };
}

export async function updateExperience(id: number, i: Record<string, unknown>) {
	const old = getExperience(id);
	if (!old) throw new Error('Esa experiencia ya no está');
	const e = parse(i, old);
	db.prepare('UPDATE experiences SET title=?, note=?, kind=?, date=?, end_date=?, done_on=? WHERE id=?').run(e.title, e.note, e.kind, e.date, e.end_date, e.done_on, id);
	const warning = await sync(id, old);
	return { experience: getExperience(id)!, warning };
}

/** Borra la experiencia, su foto y, si aún no se ha hecho, su evento del calendario */
export async function deleteExperience(id: number) {
	const e = getExperience(id);
	if (!e) return;
	if (e.event_id && !e.done_on && calendarReady())
		await google.deleteEvent(e.calendar_id!, e.event_id).catch((err) => {
			// 404 y 410: ya lo habías quitado tú del calendario
			if (!/\b(404|410)\b/.test(String(err))) throw new Error('No he podido quitarlo de tu calendario: prueba otra vez');
		});
	db.prepare('DELETE FROM experiences WHERE id = ?').run(id);
}

export function savePhoto(id: number, data: Buffer) {
	if (!getExperience(id)) throw new Error('Esa experiencia ya no está');
	db.prepare('INSERT OR REPLACE INTO experience_photos (experience_id, type, data, created_at) VALUES (?,?,?,?)').run(id, 'image/jpeg', data, Date.now());
}
export const deletePhoto = (id: number) => db.prepare('DELETE FROM experience_photos WHERE experience_id = ?').run(id);
export const getPhoto = (id: number) => db.prepare('SELECT type, data FROM experience_photos WHERE experience_id = ?').get(id) as { type: string; data: Buffer } | undefined;

/** Lo que enseña la página, ya repartido */
export function experiencesView() {
	const all = listExperiences();
	const today = localParts().date;
	const year = today.slice(0, 4);
	const end = (e: Experience) => e.end_date ?? e.date!;
	const dated = all.filter((e) => e.date && !e.done_on).sort((a, b) => a.date!.localeCompare(b.date!));
	const done = all.filter((e) => e.done_on).sort((a, b) => b.done_on!.localeCompare(a.done_on!));
	return {
		today,
		upcoming: dated.filter((e) => end(e) >= today),
		// Ya ha pasado su día y no has dicho si la hiciste
		past: dated.filter((e) => end(e) < today),
		someday: all.filter((e) => !e.date && !e.done_on),
		done: done.slice(0, 60),
		doneThisYear: done.filter((e) => e.done_on!.startsWith(year)).length,
		calendar: calendarReady()
	};
}
