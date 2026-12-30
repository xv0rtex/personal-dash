// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Las cuentas de los hábitos, sin base de datos ni red: cuándo cuenta un día, las metas por semana,
// las rachas y en qué días conviene poner las sesiones. Aparte para poder probarlas (habit-rules.test.ts).
import { addDays, daysBetween, hhmmToMinutes, minutesToHHMM, weekdayOf } from '../time.ts';
import { freeGaps, type Span } from './tars-rules.ts';

export type Rule = {
	kind: 'bool' | 'count' | 'time';
	goal: number | null;
	/** Versión mínima: con esto el día ya cuenta. En los de Sí / No, minutos (solo se enseña). */
	min_goal: number | null;
	/** 7 letras, lunes primero: 1 = sí. Con meta semanal, 2 = opcional: suma si lo haces y no se te pide. */
	days: string;
	/** Veces por semana; null = todos los días marcados */
	weekly: number | null;
	/** Semanas que no cuentan (un plan en pausa o sin empezar): por su lunes. Ni suman ni rompen la racha */
	skip?: (monday: string) => boolean;
};
export type Logs = Map<string, number>;

export const mondayOf = (date: string) => addDays(date, -weekdayOf(date));
const on = (r: Rule, date: string) => r.days[weekdayOf(date)] === '1';

/** ¿Cuenta ese día? Vale con la versión mínima. */
export function isDone(r: Rule, value: number | null | undefined): boolean {
	if (value === null || value === undefined) return false;
	if (r.kind === 'bool') return value > 0;
	return value >= Math.min(r.min_goal ?? Infinity, r.goal ?? 1);
}

/** ¿Ha llegado al objetivo entero? */
export function isFull(r: Rule, value: number | null | undefined): boolean {
	return isDone(r, value) && (r.kind === 'bool' || value! >= (r.goal ?? 1));
}

/** Días cumplidos en la semana que empieza ese lunes (cuenta cualquier día, también los no marcados) */
export function doneInWeek(r: Rule, logs: Logs, monday: string): string[] {
	return Array.from({ length: 7 }, (_, i) => addDays(monday, i)).filter((d) => isDone(r, logs.get(d)));
}

/** Racha actual: semanas si la meta es semanal; si no, días. Lo que aún está a tiempo no la rompe. */
export function streakOf(r: Rule, logs: Logs, today: string): number {
	let n = 0;
	if (r.weekly) {
		let m = mondayOf(today);
		if (doneInWeek(r, logs, m).length >= r.weekly) n++;
		for (let i = 0; i < 57; i++) {
			m = addDays(m, -7);
			if (doneInWeek(r, logs, m).length < r.weekly) {
				if (r.skip?.(m)) continue;
				break;
			}
			n++;
		}
		return n;
	}
	let d = isDone(r, logs.get(today)) ? today : addDays(today, -1);
	for (let i = 0; i < 400; i++, d = addDays(d, -1)) {
		if (!on(r, d)) continue;
		if (!isDone(r, logs.get(d))) break;
		n++;
	}
	return n;
}

/** La mejor racha de las 12 últimas semanas (o la actual, si es más larga) */
export function bestOf(r: Rule, logs: Logs, today: string): number {
	let best = streakOf(r, logs, today);
	let cur = 0;
	const step = (ok: boolean) => {
		cur = ok ? cur + 1 : 0;
		best = Math.max(best, cur);
	};
	const start = addDays(mondayOf(today), -77);
	if (r.weekly)
		for (let w = 0; w < 12; w++) {
			const ok = doneInWeek(r, logs, addDays(start, w * 7)).length >= r.weekly;
			if (ok || !r.skip?.(addDays(start, w * 7))) step(ok);
		}
	else for (let d = start; d <= today; d = addDays(d, 1)) if (on(r, d)) step(isDone(r, logs.get(d)));
	return best;
}

/** Días posibles que quedan esta semana, también los opcionales (con hoy, si aún no está hecho) */
export const daysLeft = (r: Rule, logs: Logs, today: string) =>
	Array.from({ length: 7 - weekdayOf(today) }, (_, i) => addDays(today, i)).filter((d) => r.days[weekdayOf(d)] !== '0' && !isDone(r, logs.get(d)));

/**
 * Hecho y previsto en las últimas `weeks` semanas (la última es la de hoy). Con meta semanal, esta
 * semana solo pide lo que ya no te da tiempo a recuperar: un lunes no sale un 0 %.
 */
export function tally(r: Rule, logs: Logs, today: string, weeks: number): { done: number; due: number } {
	let done = 0;
	let due = 0;
	const last = mondayOf(today);
	for (let w = 0; w < weeks; w++) {
		const m = addDays(last, -7 * w);
		if (r.weekly) {
			const n = Math.min(r.weekly, doneInWeek(r, logs, m).length);
			done += n;
			due += r.skip?.(m) ? n : w ? r.weekly : Math.max(n, r.weekly - daysLeft(r, logs, today).length);
			continue;
		}
		for (let i = 0; i < 7; i++) {
			const d = addDays(m, i);
			if (d > today || !on(r, d)) continue;
			due++;
			if (isDone(r, logs.get(d))) done++;
		}
	}
	return { done, due };
}

/** «5 semanas seguidas», «12 seguidos» */
export const streakText = (h: { weekly: number | null; streak: number }) =>
	h.weekly ? `${h.streak} ${h.streak === 1 ? 'semana seguida' : 'semanas seguidas'}` : `${h.streak} seguidos`;

/** Rachas de semanas que merece la pena celebrar */
export const isWeekMilestone = (n: number) => [2, 4, 8, 12, 26, 39].includes(n) || (n >= 52 && n % 26 === 0);

// ---- Dónde poner las sesiones --------------------------------------------------------------

export type Slot = { date: string; start: string; end: string };
export type DayBusy = { date: string; busy: Span[]; /** Minuto del día desde el que se puede (hoy, ya empezado) */ from?: number; /** Lo que dura la sesión ese día, si no es lo de siempre (correr) */ minutes?: number; /** Antes de trabajar: entre qué minutos */ early?: Span; /** Ese día el tramo empieza antes (minuto) */ opens?: number; /** Se usa antes lo de número más bajo: 0 un día normal, 1 opcional, 2 compartido con otro deporte */ tier?: number };
export type Window = { from: string; to: string; minutes: number };

/** Un respiro antes y después de cada evento */
const MARGIN = 15;
export const slotKey = (s: { date: string; start: string }) => `${s.date} ${s.start}`;

/**
 * Horas a las que cabe la sesión ese día, sin las ya descartadas: antes de trabajar (lo más tarde
 * posible, que así madrugas menos) y luego el tramo normal, de la primera a la última.
 */
export function starts(day: DayBusy, usual: Window, avoid: Set<string>): Slot[] {
	const w = { ...usual, minutes: day.minutes ?? usual.minutes };
	const from = Math.ceil(Math.max(day.opens ?? hhmmToMinutes(w.from), day.from ?? 0) / 15) * 15;
	const busy = day.busy.map((b) => ({ start: b.start - MARGIN, end: b.end + MARGIN }));
	const out: Slot[] = [];
	if (day.early) {
		const g = freeGaps(busy, Math.max(day.early.start, day.from ?? 0), day.early.end, w.minutes).at(-1);
		const t = g ? Math.floor((g.end - w.minutes) / 5) * 5 : -1;
		const s = { date: day.date, start: minutesToHHMM(t), end: minutesToHHMM(t + w.minutes) };
		if (g && t >= g.start && !avoid.has(slotKey(s))) out.push(s);
	}
	for (const g of freeGaps(busy, from, hhmmToMinutes(w.to), w.minutes))
		for (let t = Math.ceil(g.start / 15) * 15; t + w.minutes <= g.end; t += w.minutes) {
			const s = { date: day.date, start: minutesToHHMM(t), end: minutesToHHMM(t + w.minutes) };
			if (!avoid.has(slotKey(s)) && !out.some((o) => slotKey(o) === slotKey(s))) out.push(s);
		}
	return out;
}

/**
 * Reparte `n` sesiones entre los días que se puede: lo más separadas posible (también de los días ya
 * hechos o reservados, `taken`) y, a igualdad, cuanto antes, que así queda margen si falla una.
 * Los días opcionales y los compartidos (`tier`), solo para lo que no cabe en los otros. Si no caben todas, las que quepan.
 */
export function pickSlots(days: DayBusy[], w: Window, n: number, taken: string[] = [], avoid: Set<string> = new Set()): Slot[] {
	const out: Slot[] = [];
	for (const tier of [0, 1, 2]) out.push(...spread(days.filter((d) => (d.tier ?? 0) === tier), w, n - out.length, [...taken, ...out.map((s) => s.date)], avoid));
	return out.sort((a, b) => slotKey(a).localeCompare(slotKey(b)));
}

function spread(days: DayBusy[], w: Window, n: number, taken: string[], avoid: Set<string>): Slot[] {
	const options = days
		.filter((d) => !taken.includes(d.date))
		.sort((a, b) => a.date.localeCompare(b.date))
		.flatMap((d) => starts(d, w, avoid).slice(0, 1));
	const want = Math.min(n, options.length);
	if (want <= 0) return [];
	let best: Slot[] = [];
	let bestScore: number[] = [];
	const visit = (from: number, picked: Slot[]) => {
		if (picked.length === want) {
			const all = [...taken, ...picked.map((s) => s.date)].sort();
			const gaps = all.slice(1).map((d, i) => daysBetween(all[i], d));
			// Cuántas van pegadas a otra (menos es mejor) y cuándo acaban
			const score = [-gaps.filter((g) => g < 2).length, -picked.reduce((s, p) => s + daysBetween(options[0].date, p.date), 0)];
			if (!best.length || score[0] > bestScore[0] || (score[0] === bestScore[0] && score[1] > bestScore[1])) {
				best = [...picked];
				bestScore = score;
			}
			return;
		}
		for (let i = from; i < options.length; i++) visit(i + 1, [...picked, options[i]]);
	};
	visit(0, []);
	return best;
}

// ---- openGym -------------------------------------------------------------------------------

/**
 * Lo que puedes cambiar de tus mañanas: a qué hora entras cada día (lunes primero, '' = no trabajas
 * o no madrugas), cuánto necesitas entre acabar y entrar, desde qué hora se puede y cuánto antes te levantas.
 */
export type Mornings = { work: string[]; before: number; from: string; prep: number; remind: boolean };
export const MORNINGS: Mornings = { work: ['09:00', '09:00', '09:00', '09:00', '09:00', '', ''], before: 35, from: '06:00', prep: 15, remind: true };

/** El tramo de antes de trabajar. Si ese día sales antes de casa (`leave`, en minutos), manda la salida. */
export function earlySpan(m: Mornings, weekday: number, leave?: number): Span | undefined {
	const at = Math.min(m.work[weekday] ? hhmmToMinutes(m.work[weekday]) : Infinity, leave !== undefined && leave < 12 * 60 ? leave : Infinity);
	const span = { start: hhmmToMinutes(m.from), end: at - m.before };
	return at < Infinity && span.end > span.start ? span : undefined;
}

export type GymEvent = { type: string; test: boolean; date: string | null; minutes: number | null; /** Solo cardio (correr en cinta…) o con algo de fuerza */ what: 'strength' | 'cardio' | null };

/** El sobre de los webhooks de openGym ({version, id, type, data}); null si es otra cosa */
export function parseGymEvent(b: unknown): GymEvent | null {
	const e = b as { type?: unknown; test?: unknown; data?: { workout?: { date?: unknown; durationMin?: unknown; exercises?: unknown } } } | null;
	if (!e || typeof e !== 'object' || typeof e.type !== 'string' || !/^(workout|weighin)\.|^test$/.test(e.type)) return null;
	const w = e.data?.workout;
	return {
		type: e.type,
		test: e.test === true || e.type === 'test',
		date: typeof w?.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(w.date) ? w.date : null,
		minutes: typeof w?.durationMin === 'number' && Number.isFinite(w.durationMin) ? w.durationMin : null,
		what: whatWas(w?.exercises)
	};
}

/** Las series de cardio llevan minutos, distancia o velocidad; las demás, repeticiones, peso o segundos */
function whatWas(exercises: unknown): GymEvent['what'] {
	const sets = (Array.isArray(exercises) ? exercises : []).flatMap((e) => (Array.isArray(e?.sets) ? e.sets : [])) as Record<string, unknown>[];
	if (!sets.length) return null;
	const cardio = (s: Record<string, unknown>) => !!s && ('minutes' in s || 'distanceKm' in s || 'speedKmh' in s) && !('reps' in s) && !('weight' in s) && !('sides' in s);
	return sets.every(cardio) ? 'cardio' : 'strength';
}
