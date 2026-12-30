// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Reúne lo del día en que te vas a despertar para el atajo de las alarmas (las cuentas, en
// despertar-rules.ts). Solo mira: no programa la llamada ni cuenta como irse a dormir.
import { db } from './db';
import { isWorkEvent } from './context';
import { dayOff, isHoliday, suggestWake, usualTime, type WakeInput, type WakeSuggestion } from './despertar-rules';
import { feature } from './features';
import { calendarReady, mornings, sync } from './habit-plan';
import { habitViews } from './habits';
import { listEvents, type CalEvent } from './integrations/google';
import { ownEventIds } from './projectcal';
import { todoLists } from './reminders';
import { listTrips, tripsCalendarId, tripsEnabled, type PlannedLeg } from './trips';
import { upcomingDeadlines, type Deadline } from './uni';
import { sameTitle } from './week-rules';
import { addDays, localISO, localParts, localToDate, minutesToHHMM, weekdayOf } from '#lib/time.ts';

/** El atajo está esperando: lo que tarde o falle se queda fuera */
const soon = <T>(what: string, p: Promise<T>, or: T, ms = 8000): Promise<T> => {
	let t: NodeJS.Timeout;
	return Promise.race([p, new Promise<never>((_, no) => (t = setTimeout(() => no(new Error('tarda demasiado')), ms)))])
		.catch((e) => (console.warn(`[despertar] ${what}:`, e instanceof Error ? e.message : e), or))
		.finally(() => clearTimeout(t));
};

const local = (iso: string) => {
	const p = localParts(new Date(iso));
	return { date: p.date, time: minutesToHHMM(p.hour * 60 + p.minute) };
};

/**
 * Las últimas alarmas de ese día de la semana (la llamada va 5 minutos después de la primera), sin
 * contar los días que saliste de casa: lo que madrugas para ir a la oficina no vale para teletrabajar.
 */
async function usualOn(date: string, trips: boolean): Promise<string | null> {
	const today = localParts().date;
	const away = trips ? await soon<CalEvent[] | null>('traslados pasados', listEvents(addDays(today, -56), today, [tripsCalendarId()]), null) : [];
	if (!away) return null;
	const out = new Set(away.map((e) => (e.allDay ? e.start : local(e.start).date)));
	const rows = db.prepare("SELECT at FROM scheduled_calls WHERE kind = 'wake' AND status = 'done' AND reason NOT LIKE '%intento%' AND at > ? ORDER BY at DESC").all(Date.now() - 56 * 86_400_000) as { at: number }[];
	const same = rows.map((r) => local(new Date(r.at - 5 * 60_000).toISOString())).filter((p) => weekdayOf(p.date) === weekdayOf(date) && !isHoliday(p.date) && !out.has(p.date));
	return usualTime(same.slice(0, 5).map((p) => p.time));
}

type Booked = Parameters<typeof sync>[0];

async function gather(date: string): Promise<WakeInput> {
	const m = mornings();
	const cal = calendarReady();
	const moves = cal && feature('traslados') && tripsEnabled();
	const booked = feature('habitos') ? (db.prepare("SELECT * FROM habit_slots WHERE status = 'booked' AND date = ? ORDER BY start").all(date) as Booked[]) : [];
	const [events, trips, slots, deadlines, usual] = await Promise.all([
		cal ? soon<CalEvent[] | null>('calendario', listEvents(date, date), null) : null,
		moves ? soon<PlannedLeg[] | null>('traslados', listTrips(date, date), null) : undefined,
		// Si has movido o borrado la sesión en Google Calendar, manda el calendario
		Promise.all(booked.map((s) => (cal ? soon<Booked | null>('sesión', sync(s), s) : s))),
		feature('proyectos') ? soon<Deadline[]>('entregas', upcomingDeadlines({ days: 2 }), []) : [],
		usualOn(date, moves)
	]);
	const habits = feature('habitos') ? habitViews() : [];
	const sessions = slots.filter((s) => s?.date === date).map((s) => ({ title: habits.find((h) => h.id === s!.habit_id)?.name ?? 'entreno', start: s!.start }));
	const due = deadlines.filter((d) => d.date === date);
	const exams = due.filter((d) => d.kind === 'exam');
	const skip = new Set([...booked.map((s) => s.event_id), ...(trips ?? []).map((t) => t.id), ...ownEventIds(), ...due.map((d) => d.key.replace(/^cal:/, ''))]);
	const mine: WakeInput['events'] = [];
	const workEvents: string[] = [];
	const whole: string[] = [];
	for (const e of events ?? []) {
		if (skip.has(e.id)) continue;
		const start = e.allDay ? null : local(e.start);
		if (start && start.date !== date) continue;
		if (isWorkEvent(e)) {
			if (start) workEvents.push(start.time);
			continue;
		}
		if (!start) whole.push(e.title);
		// Un «Gym» puesto a mano es una sesión, aunque no la haya reservado TARS
		if (start && habits.some((h) => h.weekly && sameTitle(h.name, e.title))) {
			if (!sessions.some((s) => s.start === start.time)) sessions.push({ title: e.title, start: start.time });
		} else mine.push({ title: e.title, start: start?.time ?? null });
	}
	const todos = feature('recordatorios')
		? todoLists()
				.flatMap((l) => l.items)
				.filter((t) => t.status === 'needs_action' && t.due)
				.map((t) => ({ title: t.summary, ...(t.due!.length > 10 ? (/(Z|[+-]\d{2}:?\d{2})$/.test(t.due!) ? local(t.due!) : { date: t.due!.slice(0, 10), time: t.due!.slice(11, 16) }) : { date: t.due!, time: null }) }))
				.filter((t) => t.date === date)
				.map((t) => ({ title: t.title, start: t.time }))
		: [];
	return {
		date,
		today: localParts().date,
		work: m.work,
		before: m.before,
		prep: m.prep,
		off: dayOff(whole) ?? (isHoliday(date) ? 'festivo' : null),
		usual,
		sessions,
		events: cal && !events ? null : mine.concat(due.filter((d) => d.kind === 'event').map((d) => ({ title: d.title, start: d.time }))),
		workEvents,
		trips: trips && trips.map((t) => ({ to: t.to_label, leave: t.leave })),
		exams: exams.map((d) => ({ title: d.title, start: d.time })),
		due: due.filter((d) => d.kind !== 'exam' && d.kind !== 'event').map((d) => d.title),
		todos
	};
}

export type NextWake = WakeSuggestion & { date: string; at: string; text: string };

/** Pasada la medianoche, «mañana» es el día que acaba de empezar, salvo que esa hora ya haya pasado */
export async function recommendWake(): Promise<NextWake> {
	const now = localParts();
	let date = now.hour < 12 ? now.date : addDays(now.date, 1);
	let s = suggestWake(await gather(date));
	if (localToDate(date, s.time).getTime() <= Date.now()) {
		date = addDays(date, 1);
		s = suggestWake(await gather(date));
	}
	return { ...s, date, at: localISO(date, s.time), text: `${s.summary}\n\n${s.reason}` };
}
