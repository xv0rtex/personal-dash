// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// El plan de correr guardado. Aparte de run.ts para que los hábitos puedan mirar las pausas sin
// depender de él.
import { getSetting, setSetting } from './db';
import { mondayOf, resume, type PlanWeek, type RunConfig } from './run-rules';
import { addDays, localParts } from '#lib/time.ts';

export type Saved = { cfg: RunConfig; weeks: PlanWeek[]; habit: number; /** En pausa desde el lunes de esa semana */ paused?: string };

export function loadPlan(): Saved | null {
	try {
		return JSON.parse(getSetting('run.plan', 'null')) as Saved | null;
	} catch {
		return null;
	}
}
export const storePlan = (s: Saved) => setSetting('run.plan', JSON.stringify(s));

/** Las semanas tal como quedan hoy: en pausa, contando con volver el lunes que viene */
export function weeksOf(s: Saved, today = localParts().date): PlanWeek[] {
	if (!s.paused) return s.weeks;
	const monday = mondayOf(today);
	return resume(s.weeks, s.paused, addDays(monday > s.paused ? monday : s.paused, 7), s.cfg.race);
}

/** Las semanas en que el hábito de correr no cuenta: antes de empezar, la de prueba y las de pausa */
export function restWeeks(habitId: number): ((monday: string) => boolean) | undefined {
	const s = loadPlan();
	if (s?.habit !== habitId) return undefined;
	const weeks = weeksOf(s);
	const off = new Set(weeks.filter((w) => w.extra === 'pausa' || w.extra === 'probar').map((w) => w.monday));
	return (monday) => monday < weeks[0].monday || off.has(monday);
}
