// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// La página de Objetivos: tu progreso semana a semana y una tarjeta por hábito.
import { db } from './db';
import { habitViews, type HabitView } from './habits';
import { calendarReady, planView } from './habit-plan';
import { currentBook, readingHabit } from './ocio';
import { runView } from './run';
import { restWeeks } from './run-store';
import { bar, leftToday, monthMarks, weekRow, windowOf, type Bar } from './objetivos-rules';
import { mondayOf } from './habit-rules';
import { buttons, getNudge } from './tars';
import { addDays, localParts, weekdayOf } from '#lib/time.ts';
import { sayDay } from './habit-plan';

const isSleep = (h: HabitView) => /sueño|dormir/i.test(h.name);

/** Una fila por hábito con las semanas de nueve meses atrás y tres adelante */
export function progressView(views: HabitView[]) {
	const today = localParts().date;
	const mondays = windowOf(today);
	const logs = db.prepare('SELECT habit_id, date, value FROM habit_logs WHERE date BETWEEN ? AND ?').all(mondays[0], addDays(mondays.at(-1)!, 6)) as { habit_id: number; date: string; value: number }[];
	const rows = views.map((h) => {
		const mine = new Map(logs.filter((l) => l.habit_id === h.id).map((l) => [l.date, l.value]));
		const first = [...mine.keys()].sort()[0];
		const created = localParts(new Date(h.created_at)).date;
		// Con días apuntados de antes de crearlo (llegaron del iPhone), cuenta desde el primero
		const since = first && first < created ? first : created;
		return { id: h.id, name: h.name, ...weekRow({ ...h, skip: h.weekly ? restWeeks(h.id) : undefined }, mine, mondays, today, since) };
	});
	return { weeks: mondays.length, months: monthMarks(mondays), rows };
}

/** Los siete días de la tarjeta: con meta semanal, esta semana; si no, los siete últimos */
function barsOf(h: HabitView, planned: Set<string>): Bar[] {
	const today = localParts().date;
	const from = h.weekly ? mondayOf(today) : addDays(today, -6);
	const cells = new Map(h.history.map((c) => [c.date, c]));
	return Array.from({ length: 7 }, (_, i) => {
		const date = addDays(from, i);
		const c = cells.get(date);
		const value = h.kind === 'bool' ? (c?.done ? 1 : undefined) : c?.value;
		const due = h.weekly ? date >= today && planned.has(date) : date === today && h.days[weekdayOf(date)] === '1';
		return bar(h, date, value, !!c?.estimated, due);
	});
}

export function goalsView() {
	const views = habitViews();
	const today = localParts().date;
	const run = runView();
	const reading = readingHabit();
	const book = currentBook();
	const habits = views.map((h) => {
		const p = h.weekly ? planView(h) : null;
		const n = p?.open ? getNudge(p.open) : null;
		const btns = n ? buttons(n).flat() : [];
		const isRun = run?.habit === h.id;
		const session = isRun && !run.ended ? run.next : null;
		const planned = new Set(p?.slots.filter((s) => !s.done).map((s) => s.date) ?? []);
		if (isRun) for (const s of run.weeks[run.current]?.sessions ?? []) if (!s.run) planned.add(s.date);
		const slot = p?.slots.find((s) => !s.done && s.date >= today);
		let line = '';
		if (reading?.id === h.id && book) line = `${book.title}${book.page ? `, página ${book.page}${book.pages ? ` de ${book.pages}` : ''}` : ''}.`;
		else if (session) line = `${session.date < today ? 'Pendiente' : sayDay(session.date).replace(/^./, (c) => c.toUpperCase())}: ${session.title.replace(/^./, (c) => c.toLowerCase())}`;
		else if (slot) line = `Lo siguiente, ${slot.date === today ? 'hoy' : sayDay(slot.date)} a las ${slot.start}.`;
		else if (isSleep(h) && h.history.find((c) => c.date === today)?.estimated) line = 'Anoche, calculado: del atajo a la alarma. Las rayadas son noches sin reloj.';
		else if (h.source === 'health' && !h.weekly && !isSleep(h)) line = 'Llegan solos con el atajo del iPhone.';
		else if (h.best > 1) line = h.weekly ? `Tu mejor racha son ${h.best} semanas.` : `Tu mejor racha son ${h.best} días.`;
		return {
			...h,
			sleep: isSleep(h),
			run: isRun,
			bars: barsOf(h, planned),
			line,
			sessions: p && { missing: h.plan ? p.missing : 0, open: n && btns.length ? { id: n.id, title: n.title, body: n.body, buttons: btns } : null }
		};
	});
	const due = views.filter((h) => h.scheduledToday);
	return {
		today,
		habits,
		progress: progressView(views),
		done: due.filter((h) => h.doneToday).length,
		due: due.length,
		left: leftToday(due.filter((h) => !h.doneToday), due.length),
		goals: run?.goals ?? [],
		calendar: calendarReady()
	};
}
