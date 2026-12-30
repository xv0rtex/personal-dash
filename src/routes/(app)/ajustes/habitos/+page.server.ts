// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { listHabits } from '#lib/server/habits.ts';
import { config, integrations } from '#lib/server/config.ts';
import { callsEnabled } from '#lib/server/calls.ts';
import { getSetting } from '#lib/server/db.ts';
import { calendarReady, mornings } from '#lib/server/habit-plan.ts';

/** Lo último que mandó openGym, para saber si está bien conectado */
type Ping = { at: number; test: boolean; counted: boolean; minutes: number | null };

export function load() {
	const habits = listHabits(true);
	const pings: Record<number, Ping> = {};
	for (const h of habits) {
		const raw = h.source === 'opengym' ? getSetting(`habit.hook:${h.id}`) : '';
		if (raw) pings[h.id] = JSON.parse(raw) as Ping;
	}
	return { habits, pings, origin: config.origin, ha: integrations.ha(), calendar: calendarReady(), mornings: mornings(), calls: callsEnabled() };
}
