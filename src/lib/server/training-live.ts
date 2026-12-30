// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// El entreno en la pantalla bloqueada: sale a la hora de la sesión reservada (o al empezar a correr
// con el Apple Watch) y se quita cuando consta el entreno, o a su hora de acabar.
import { db } from './db';
import { sync, type SlotRow } from './habit-plan';
import { getHabit, getLog, isDone, listHabits } from './habits';
import { closeLive, currentLive, liveOn, showLive } from './live';
import { once } from './notify';
import { runHabitId, runMinutesOn, runView } from './run';
import { trainingView } from './training';
import { isGym } from './training-rules';
import { hhmmToMinutes, localParts, localToDate } from '#lib/time.ts';

const doneToday = (id: number, date: string) => {
	const h = getHabit(id);
	return !h || isDone(h, getLog(id, date));
};

function show(habit: number, endsAt: number) {
	const run = habit === runHabitId();
	const today = localParts().date;
	const cur = currentLive();
	const session = run ? runView()?.weeks.flatMap((w) => w.sessions).find((x) => x.date === today && !x.run) : null;
	const routine = run ? null : trainingView().days.find((d) => d.today)?.gym?.routine;
	showLive({
		// Si ya estaba puesta la de este entreno, se actualiza
		tag: cur?.kind === 'entreno' && cur.habit === habit ? cur.tag : `vida-entreno-${habit}-${Date.now().toString(36)}`,
		kind: 'entreno',
		title: session ? `Correr: ${session.title}` : (routine ?? getHabit(habit)?.name ?? 'Entreno'),
		endsAt,
		habit,
		icon: run ? 'mdi:run' : 'mdi:dumbbell'
	});
}

/** Lo llama el planificador en cada ronda */
export async function checkTraining(now = localParts()) {
	const cur = currentLive();
	if (cur?.kind === 'entreno' && cur.habit && doneToday(cur.habit, now.date)) closeLive('entreno');
	// Una a la vez: un foco en marcha no se interrumpe
	if (cur || !liveOn('entreno')) return;
	const min = now.hour * 60 + now.minute;
	const runId = runHabitId();
	const mine = new Set(listHabits().filter((h) => h.id === runId || isGym(h)).map((h) => h.id));
	const rows = db.prepare("SELECT * FROM habit_slots WHERE status = 'booked' AND date = ? ORDER BY start").all(now.date) as SlotRow[];
	const at = (s: SlotRow) => min >= hhmmToMinutes(s.start) && min < hhmmToMinutes(s.end) - 5;
	for (const row of rows) {
		const key = `live:${row.id}:${row.date}:${row.start}`;
		if (!mine.has(row.habit_id) || !at(row) || doneToday(row.habit_id, now.date)) continue;
		if (db.prepare('SELECT 1 FROM notifications_sent WHERE key = ?').get(key)) continue;
		// Si has movido o borrado el evento, manda el calendario
		const s = await sync(row);
		if (!s || s.date !== now.date || !at(s) || currentLive() || !once(key)) continue;
		return show(s.habit_id, localToDate(s.date, s.end).getTime());
	}
}

/** Has empezado a correr con el reloj: la cuenta atrás va desde ahora */
export function runStarted() {
	const id = runHabitId();
	if (id === null || !liveOn('entreno') || currentLive()?.kind === 'foco') return;
	show(id, Date.now() + (runMinutesOn(id, localParts().date) ?? 45) * 60_000);
}

/** Ha llegado un entreno terminado */
export const trainingEnded = () => closeLive('entreno');
