// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Reglas de Objetivos (con pruebas en objetivos-rules.test.ts): el progreso por semanas, lo que queda hoy,
// a qué hora cabe una peli y qué vale como entrada del diario.
import { addDays, formatDuration, hhmmToMinutes, minutesToHHMM, weekdayOf } from '../time.ts';
import { doneInWeek, isDone, isFull, mondayOf, type Logs, type Rule } from './habit-rules.ts';

// ---- El progreso, semana a semana --------------------------------------------------------------

/** El mismo día de otro mes; si no existe (31 de febrero), el último */
export function addMonths(date: string, n: number): string {
	const [y, m, d] = date.split('-').map(Number);
	const first = new Date(Date.UTC(y, m - 1 + n, 1));
	const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
	return `${first.toISOString().slice(0, 7)}-${String(Math.min(d, last)).padStart(2, '0')}`;
}

export const BACK = 9;
export const AHEAD = 3;
/** Los lunes que se ven: nueve meses atrás y tres adelante. Avanza sola con los días. */
export function windowOf(today: string): string[] {
	const out: string[] = [];
	const end = addMonths(today, AHEAD);
	for (let m = mondayOf(addMonths(today, -BACK)); m <= end; m = addDays(m, 7)) out.push(m);
	return out;
}

/** En qué semana (desde 0) empieza cada mes, para las etiquetas */
export function monthMarks(mondays: string[]): { month: number; week: number }[] {
	const out: { month: number; week: number }[] = [];
	mondays.forEach((m, week) => {
		const month = Number(addDays(m, 6).slice(5, 7));
		if (out.at(-1)?.month !== month) out.push({ month, week });
	});
	// Un mes que solo asoma por un borde no lleva etiqueta: no cabe. El mismo mes puede salir en los dos.
	return out.filter((x, i) => (out[i + 1]?.week ?? mondays.length) - x.week >= 3);
}

/**
 * future: aún no ha llegado · before: el hábito no existía · rest: semana de descanso del plan ·
 * 0 a 2: nada, algo, la mitad o más · 3: cumplida.
 */
export type WeekLevel = 'future' | 'before' | 'rest' | 0 | 1 | 2 | 3;
export type WeekCell = { monday: string; level: WeekLevel; now: boolean };

/**
 * Con meta semanal, cumplida es llegar a la meta. Los diarios perdonan un fallo si tocan cinco días o
 * más: una noche mala no tira la semana.
 */
export function weekLevel(r: Rule, logs: Logs, monday: string, today: string): 0 | 1 | 2 | 3 {
	const done = doneInWeek(r, logs, monday).length;
	if (r.weekly) return done >= r.weekly ? 3 : done === 0 ? 0 : done / r.weekly >= 0.5 ? 2 : 1;
	const due = Array.from({ length: 7 }, (_, i) => addDays(monday, i)).filter((d) => r.days[weekdayOf(d)] === '1');
	if (!due.length) return 0;
	const hit = due.filter((d) => isDone(r, logs.get(d))).length;
	const need = due.length >= 5 ? due.length - 1 : due.length;
	if (hit >= need) return 3;
	// Lo que aún no ha llegado no cuenta como fallo
	const past = due.filter((d) => d <= today).length;
	return hit === 0 ? 0 : hit / Math.max(1, past) >= 0.5 ? 2 : 1;
}

export function weekRow(r: Rule, logs: Logs, mondays: string[], today: string, since: string): { cells: WeekCell[]; done: number; of: number } {
	const current = mondayOf(today);
	let done = 0;
	let of = 0;
	const cells = mondays.map((monday): WeekCell => {
		const now = monday === current;
		if (monday > current) return { monday, level: 'future', now };
		if (addDays(monday, 6) < since) return { monday, level: 'before', now };
		const level = weekLevel(r, logs, monday, today);
		if (level === 3) done++;
		else if (r.skip?.(monday)) return { monday, level: 'rest', now };
		// La de ahora solo suma si ya está cumplida
		if (level === 3 || !now) of++;
		return { monday, level, now };
	});
	return { cells, done, of };
}

// ---- Las barras de cada tarjeta ----------------------------------------------------------------

/** full: objetivo entero · part: algo · est: calculado, no medido · plan: previsto · rest: no toca */
export type BarKind = 'full' | 'part' | 'est' | 'plan' | 'rest';
export type Bar = { date: string; kind: BarKind; height: number };

export function bar(r: Rule, date: string, value: number | undefined, estimated: boolean, planned: boolean): Bar {
	if (!value) return { date, kind: planned ? 'plan' : 'rest', height: planned ? 100 : 10 };
	const ratio = r.kind === 'bool' || !r.goal ? 1 : value / r.goal;
	const height = Math.max(14, Math.min(100, Math.round(ratio * 100)));
	return { date, kind: estimated ? 'est' : isFull(r, value) ? 'full' : 'part', height };
}

// ---- Lo que queda hoy --------------------------------------------------------------------------

export type Pending = { name: string; kind: 'bool' | 'count' | 'time'; goal: number | null; unit: string | null; today: number | null };

const low = (s: string) => (/^\p{Lu}(?!\p{Lu})/u.test(s) ? s[0].toLowerCase() + s.slice(1) : s);
const isSleep = (name: string) => /sueño|dormir/i.test(name);

const isVerb = (name: string) => /^\p{L}+[aei]r$/u.test(name);

/** «8 min de lectura», «leer 8 min», «2.760 pasos», «estirar» */
function one(h: Pending): string {
	const name = low(h.name);
	const left = h.goal ? Math.max(0, h.goal - (h.today ?? 0)) : 0;
	if (h.kind === 'bool' || !left) return name;
	const put = (n: string) => (isVerb(name) ? `${name} ${n}` : `${n} de ${name}`);
	if (h.kind === 'time') return put(formatDuration(Math.ceil(left)));
	const n = `${(Math.round(left * 10) / 10).toLocaleString('es-ES', { useGrouping: 'always' } as Intl.NumberFormatOptions)}${h.unit ? ` ${h.unit}` : ''}`;
	return h.unit && low(h.unit) === name ? n : put(n);
}

/** El sueño no se dice: ya no se puede hacer hoy */
export function leftToday(pending: Pending[], due: number): string {
	const list = pending.filter((h) => !isSleep(h.name)).map(one);
	if (!due) return 'Hoy no toca nada: descansa.';
	if (!list.length) return pending.length ? 'Lo demás de hoy, hecho.' : 'Hoy, todo hecho.';
	const text = list.length > 1 ? `${list.slice(0, -1).join(', ')} y ${list.at(-1)}` : list[0];
	return `Te queda: ${text}.`;
}

// ---- Una peli para esta noche --------------------------------------------------------------------

const EARLIEST = 20 * 60 + 30;
const LATEST_END = 24 * 60 + 30;

/**
 * Primer hueco de la noche donde cabe, a en punto o a y media; null si no da tiempo. `busy`: minutos
 * desde las 00:00 de lo que tienes hoy.
 */
export function movieSlot(minutes: number, busy: { from: number; to: number }[], now: number): { start: string; end: string } | null {
	const length = Math.max(30, minutes);
	for (let s = Math.max(EARLIEST, Math.ceil(now / 30) * 30); s + length <= LATEST_END; s += 30) {
		if (busy.some((b) => b.from < s + length && b.to > s)) continue;
		return { start: minutesToHHMM(s % 1440), end: minutesToHHMM((s + length) % 1440) };
	}
	return null;
}

/** Los minutos ocupados de un día a partir de horas «21:00»; si acaba al día siguiente, hasta las 24:00 */
export const busyOf = (from: string, to: string, nextDay = false) => ({ from: hhmmToMinutes(from), to: nextDay ? 1440 : hhmmToMinutes(to) });

// ---- Diario --------------------------------------------------------------------------------------

export const DIARY_MAX = 20_000;
export type DiaryBody = { text: string; score: number | null; photos: string[] };

/** Texto y nota son opcionales, pero algo tiene que haber */
export function parseDiary(b: Record<string, unknown>): { text: string; score: number | null } {
	const text = typeof b.text === 'string' ? b.text.replace(/\r\n/g, '\n').trim() : '';
	if (text.length > DIARY_MAX) throw new Error('Es demasiado largo: 20.000 letras como mucho');
	const s = b.score;
	if (s !== null && s !== undefined && !(typeof s === 'number' && Number.isInteger(s) && s >= 0 && s <= 10)) throw new Error('La nota va de 0 a 10');
	return { text, score: (s as number | null | undefined) ?? null };
}

/** El mismo día del año pasado; si aún no hay diario de entonces, el del mes pasado */
export function lookBack(today: string, has: (date: string) => boolean): { date: string; label: 'year' | 'month' } | null {
	const year = addMonths(today, -12);
	if (has(year)) return { date: year, label: 'year' };
	const month = addMonths(today, -1);
	return has(month) ? { date: month, label: 'month' } : null;
}
