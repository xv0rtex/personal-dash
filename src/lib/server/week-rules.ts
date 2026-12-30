// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Las cuentas de la llamada de planificación, sin base de datos ni red: qué se puede guardar, qué se
// pisa y cómo se cuenta cada día. Aparte para poder probarlas (week-rules.test.ts).
import { daysBetween, hhmmToMinutes, minutesToHHMM } from '../time.ts';
import { freeGaps, type Span } from './tars-rules.ts';

export type Busy = Span & { title: string };
export type PlanItem = { title: string; date: string; start: string; end: string; habit_id?: number; notes?: string };

/** Lo que cabe en un plan y hasta cuándo se puede planificar */
export const MAX_ITEMS = 14;
export const MAX_DAYS = 14;
/** De qué hora a qué hora se cuentan los huecos libres */
const DAY = { start: 8 * 60, end: 22 * 60 };

const HM = /^([01]?\d|2[0-3]):([0-5]\d)$/;
const isDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;
const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
export const sameTitle = (a: string, b: string) => norm(a) === norm(b);

/** Lo que manda el modelo, limpio. Lanza un error que se pueda decir en voz alta. */
export function cleanItems(raw: unknown, now: { date: string; minute: number }): PlanItem[] {
	if (!Array.isArray(raw) || !raw.length) throw new Error('El plan está vacío');
	if (raw.length > MAX_ITEMS) throw new Error(`Son demasiadas cosas de una vez: como mucho ${MAX_ITEMS}`);
	return raw.map((r: Record<string, unknown>) => {
		const title = String(r?.title ?? '').trim().slice(0, 200);
		if (!title) throw new Error('Falta el título de una de las cosas');
		const date = String(r.date ?? '');
		if (!isDate(date)) throw new Error(`«${title}»: la fecha va como AAAA-MM-DD`);
		const start = String(r.start ?? '');
		const end = String(r.end ?? '');
		if (!HM.test(start) || !HM.test(end)) throw new Error(`«${title}»: faltan la hora de inicio y la de fin, como HH:MM`);
		if (hhmmToMinutes(end) <= hhmmToMinutes(start)) throw new Error(`«${title}»: tiene que acabar después de empezar`);
		const ahead = daysBetween(now.date, date);
		if (ahead < 0 || (ahead === 0 && hhmmToMinutes(start) < now.minute)) throw new Error(`«${title}»: el ${date} a las ${start} ya ha pasado`);
		if (ahead > MAX_DAYS) throw new Error(`«${title}»: solo se planifican los próximos ${MAX_DAYS} días`);
		const habit = Number(r.habit_id);
		return {
			title,
			date,
			start: start.padStart(5, '0'),
			end: end.padStart(5, '0'),
			...(Number.isInteger(habit) && habit > 0 ? { habit_id: habit } : {}),
			...(typeof r.notes === 'string' && r.notes.trim() ? { notes: r.notes.trim().slice(0, 1000) } : {})
		};
	});
}

/** Lo que ya está tal cual en el calendario (se repite la orden tras un corte): no se crea otra vez */
export const isThere = (i: PlanItem, busy: Busy[]) => busy.some((b) => sameTitle(b.title, i.title) && b.start === hhmmToMinutes(i.start) && b.end === hhmmToMinutes(i.end));

/** Con qué se pisa cada cosa: con el calendario o con otra del mismo plan */
export function clashes(items: PlanItem[], busyOn: (date: string) => Busy[]): string[] {
	const span = (i: PlanItem): Busy => ({ start: hhmmToMinutes(i.start), end: hhmmToMinutes(i.end), title: i.title });
	return items.flatMap((i, k) => {
		const me = span(i);
		return [...busyOn(i.date), ...items.slice(0, k).filter((o) => o.date === i.date).map(span)]
			.filter((b) => b.start < me.end && me.start < b.end)
			.map((b) => `${i.title} (${i.date}, ${i.start}–${i.end}) se pisa con «${b.title}» (${minutesToHHMM(b.start)}–${minutesToHHMM(Math.min(b.end, 24 * 60 - 1))})`);
	});
}

/** Los ratos libres de un día, de al menos una hora: «08:00–10:00, 13:30–22:00» */
export function freeText(busy: Span[], from = 0): string {
	const gaps = freeGaps(busy, Math.max(DAY.start, from), DAY.end, 60);
	return gaps.map((g) => `${minutesToHHMM(g.start)}–${minutesToHHMM(g.end)}`).join(', ') || 'nada';
}
