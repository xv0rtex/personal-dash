// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { randomBytes } from 'node:crypto';
import { db } from './db';
import { addDays, localParts, weekdayOf } from '#lib/time.ts';
import { bestOf, daysLeft, doneInWeek, isDone, isFull, mondayOf, streakOf, tally } from './habit-rules';
import { restWeeks } from './run-store';

export { isDone };

export type HabitKind = 'bool' | 'count' | 'time';
export type HabitSource = 'manual' | 'webhook' | 'opengym' | 'ha' | 'health';

export type Habit = {
	id: number;
	name: string;
	kind: HabitKind;
	goal: number | null;
	/** Versión mínima: con esto el día ya cuenta (en los de Sí / No, minutos y solo se enseña) */
	min_goal: number | null;
	unit: string | null;
	days: string; // 7 chars, lunes primero (con meta semanal: 1 = puedes, 2 = opcional)
	/** Veces por semana; null = todos los días marcados en `days` */
	weekly: number | null;
	/** 1 = TARS le busca hueco en el calendario; cuánto dura y entre qué horas */
	plan: number;
	session_min: number;
	slot_from: string;
	slot_to: string;
	/** 1 = mejor antes de trabajar; slot_from y slot_to quedan para cuando no cabe o falla */
	early: number;
	reminder_time: string | null;
	source: HabitSource;
	source_ref: string | null;
	webhook_token: string | null;
	position: number;
	archived_at: number | null;
	created_at: number;
};

export type HabitView = Habit & {
	today: number | null;
	doneToday: boolean;
	/** Toca hoy. Con meta semanal: si está hecho, si hay sesión reservada o si aún llegas pero no te sobra ningún día */
	scheduledToday: boolean;
	/** Días seguidos o, con meta semanal, semanas seguidas */
	streak: number;
	best: number;
	/** Tiene una sesión reservada hoy en el calendario */
	booked: boolean;
	/** Veces cumplido esta semana (de lunes a domingo) */
	weekDone: number;
	/** Esta semana y las 12 últimas: hecho y previsto */
	rates: { week: { done: number; due: number }; total: { done: number; due: number } };
	week: { date: string; scheduled: boolean; done: boolean; isToday: boolean; value: number | null }[];
	history: HeatCell[]; // 12 semanas completas (lunes a domingo) para el heatmap
};

export const listHabits = (includeArchived = false) =>
	db
		.prepare(`SELECT * FROM habits ${includeArchived ? '' : 'WHERE archived_at IS NULL'} ORDER BY archived_at IS NOT NULL, position, id`)
		.all() as Habit[];

export const getHabit = (id: number) =>
	db.prepare('SELECT * FROM habits WHERE id = ?').get(id) as Habit | undefined;

const scheduledOn = (h: Habit, date: string) => h.days[weekdayOf(date)] === '1';

/** Un día del heatmap. done = cuenta (con la versión mínima, nivel 2); off = no tocaba ese día; future = aún no ha llegado. */
export type HeatCell = { date: string; level: 0 | 1 | 2 | 3; done?: boolean; off?: boolean; future?: boolean; value?: number; estimated?: boolean };
// 26 semanas: los heatmaps enseñan las que quepan a lo ancho (las estadísticas, solo las 12 últimas)
export const HEAT_DAYS = 182;

export function habitViews(): HabitView[] {
	const today = localParts().date;
	const from = addDays(today, -400);
	const habits = listHabits();
	const logs = db
		.prepare('SELECT habit_id, date, value, estimated FROM habit_logs WHERE date >= ?')
		.all(from) as { habit_id: number; date: string; value: number; estimated: number }[];
	const guessed = new Set(logs.filter((l) => l.estimated).map((l) => `${l.habit_id}:${l.date}`));
	const byHabit = new Map<number, Map<string, number>>();
	for (const l of logs) {
		if (!byHabit.has(l.habit_id)) byHabit.set(l.habit_id, new Map());
		byHabit.get(l.habit_id)!.set(l.date, l.value);
	}
	const monday = mondayOf(today);
	const booked = new Set((db.prepare("SELECT habit_id FROM habit_slots WHERE date = ? AND status = 'booked'").all(today) as { habit_id: number }[]).map((r) => r.habit_id));
	return habits.map((row) => {
		const h = { ...row, skip: row.weekly ? restWeeks(row.id) : undefined };
		const m = byHabit.get(h.id) ?? new Map<string, number>();
		const todayVal = m.get(today) ?? null;
		const weekDone = doneInWeek(h, m, monday).length;
		const doneToday = isDone(h, todayVal);
		const missing = h.weekly ? h.weekly - weekDone : 0;
		const scheduledToday = h.weekly ? doneToday || (missing > 0 && !h.skip?.(monday) && (booked.has(h.id) || (daysLeft(h, m, today).includes(today) && daysLeft(h, m, today).length === missing))) : scheduledOn(h, today);
		// Con meta semanal ningún día suelto «tocaba»: solo se ven los hechos
		const expected = (date: string) => !h.weekly && scheduledOn(h, date);
		const week = Array.from({ length: 7 }, (_, i) => {
			// Los últimos 7 días, con hoy a la derecha (así siempre se ven los anteriores)
			const date = addDays(today, i - 6);
			return { date, scheduled: expected(date), done: isDone(h, m.get(date)), isToday: date === today, value: m.get(date) ?? null };
		});
		// Semanas completas que acaban el domingo de esta semana: el heatmap queda rectangular
		const start = addDays(monday, -(HEAT_DAYS - 7));
		const history = Array.from({ length: HEAT_DAYS }, (_, i): HeatCell => {
			const date = addDays(start, i);
			if (date > today) return { date, level: 0, future: true };
			const v = m.get(date);
			let level: 0 | 1 | 2 | 3 = 0;
			const done = isDone(h, v);
			if (isFull(h, v)) level = 3;
			else if (done) level = 2;
			else if (v && v > 0) level = h.goal ? (v / h.goal >= 0.5 ? 2 : 1) : 2;
			const cell: HeatCell = expected(date) || level ? { date, level } : { date, level, off: true };
			if (done) cell.done = true;
			if (v !== undefined && h.kind !== 'bool') cell.value = v;
			if (guessed.has(`${h.id}:${date}`)) cell.estimated = true;
			return cell;
		});
		return {
			...row,
			today: todayVal,
			doneToday,
			scheduledToday,
			streak: streakOf(h, m, today),
			best: bestOf(h, m, today),
			booked: booked.has(h.id),
			weekDone,
			rates: { week: tally(h, m, today, 1), total: tally(h, m, today, 12) },
			week,
			history
		};
	});
}

/** Heatmap global: porcentaje de hábitos cumplidos cada día. */
export function globalHeatmap(views: HabitView[]): HeatCell[] {
	if (views.length === 0) return [];
	return views[0].history.map((c0, i) => {
		const date = c0.date;
		if (c0.future) return { date, level: 0, future: true };
		// Los de meta semanal solo cuentan el día que los haces: descansar no resta
		const scheduled = views.filter((v) => (v.weekly ? v.history[i].done : v.days[weekdayOf(date)] === '1'));
		if (scheduled.length === 0) return { date, level: 0, off: true };
		const done = scheduled.filter((v) => v.history[i].done).length / scheduled.length;
		const level = done === 0 ? 0 : done < 0.5 ? 1 : done < 1 ? 2 : 3;
		return { date, level: level as 0 | 1 | 2 | 3 };
	});
}

/** `estimated`: no es un dato medido. Cualquier otro apunte de ese día lo sustituye y quita la marca. */
export function setLog(habitId: number, date: string, value: number | null, estimated = false) {
	if (value === null || value <= 0) {
		db.prepare('DELETE FROM habit_logs WHERE habit_id = ? AND date = ?').run(habitId, date);
	} else {
		db.prepare(
			'INSERT INTO habit_logs (habit_id, date, value, estimated) VALUES (?,?,?,?) ON CONFLICT(habit_id, date) DO UPDATE SET value = excluded.value, estimated = excluded.estimated'
		).run(habitId, date, value, estimated ? 1 : 0);
	}
}

export function getLog(habitId: number, date: string): number | null {
	const r = db.prepare('SELECT value FROM habit_logs WHERE habit_id = ? AND date = ?').get(habitId, date) as
		| { value: number }
		| undefined;
	return r?.value ?? null;
}

/** Marca/desmarca. En hábitos con objetivo, marcar = poner el objetivo. */
export function toggleToday(habitId: number): { before: number | null; after: number | null } {
	const h = getHabit(habitId);
	if (!h) throw new Error('Hábito no encontrado');
	const date = localParts().date;
	const before = getLog(habitId, date);
	const after = isDone(h, before) ? null : h.kind === 'bool' ? 1 : (h.goal ?? 1);
	setLog(habitId, date, after);
	return { before, after };
}

export type HabitInput = {
	name: string;
	kind: HabitKind;
	goal: number | null;
	unit: string | null;
	days: string;
	reminder_time: string | null;
	source: HabitSource;
	source_ref: string | null;
	weekly?: number | null;
	min_goal?: number | null;
	plan?: boolean;
	session_min?: number;
	slot_from?: string;
	slot_to?: string;
	early?: boolean;
};

const extras = (i: HabitInput) => [i.weekly ?? null, i.min_goal ?? null, i.plan && i.weekly ? 1 : 0, i.session_min ?? 60, i.slot_from ?? '08:00', i.slot_to ?? '21:30', i.early && i.plan && i.weekly ? 1 : 0];
/** Las fuentes que se marcan llamando a una URL secreta */
const hooked = (s: HabitSource) => s === 'webhook' || s === 'opengym';

export function createHabit(input: HabitInput): number {
	const pos = (db.prepare('SELECT COALESCE(MAX(position), -1) + 1 AS p FROM habits').get() as { p: number }).p;
	const r = db
		.prepare(
			'INSERT INTO habits (name, kind, goal, unit, days, reminder_time, source, source_ref, webhook_token, position, created_at, weekly, min_goal, plan, session_min, slot_from, slot_to, early) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)'
		)
		.run(
			input.name,
			input.kind,
			input.goal,
			input.unit,
			input.days,
			input.reminder_time,
			input.source,
			input.source_ref,
			hooked(input.source) ? randomBytes(24).toString('base64url') : null,
			pos,
			Date.now(),
			...extras(input)
		);
	return Number(r.lastInsertRowid);
}

export function updateHabit(id: number, input: HabitInput) {
	const h = getHabit(id);
	if (!h) throw new Error('Hábito no encontrado');
	const token = hooked(input.source) ? (h.webhook_token ?? randomBytes(24).toString('base64url')) : null;
	db.prepare(
		'UPDATE habits SET name=?, kind=?, goal=?, unit=?, days=?, reminder_time=?, source=?, source_ref=?, webhook_token=?, weekly=?, min_goal=?, plan=?, session_min=?, slot_from=?, slot_to=?, early=? WHERE id=?'
	).run(input.name, input.kind, input.goal, input.unit, input.days, input.reminder_time, input.source, input.source_ref, token, ...extras(input), id);
}

export function setArchived(id: number, archived: boolean) {
	db.prepare('UPDATE habits SET archived_at = ? WHERE id = ?').run(archived ? Date.now() : null, id);
}

export function deleteHabit(id: number) {
	db.prepare('DELETE FROM habits WHERE id = ?').run(id);
}

export function reorder(ids: number[]) {
	const upd = db.prepare('UPDATE habits SET position = ? WHERE id = ?');
	db.transaction(() => ids.forEach((id, i) => upd.run(i, id)))();
}

export const habitByToken = (token: string) =>
	db.prepare('SELECT * FROM habits WHERE webhook_token = ? AND archived_at IS NULL').get(token) as Habit | undefined;
