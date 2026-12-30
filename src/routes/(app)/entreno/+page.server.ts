// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { trainingPage } from '#lib/server/training.ts';
import { weeksNeeded } from '#lib/server/run-rules.ts';
import { getHabit } from '#lib/server/habits.ts';
import { runHabitId } from '#lib/server/run.ts';
import { config } from '#lib/server/config.ts';
import { addDays, localParts, weekdayOf } from '#lib/time.ts';

export function load() {
	const today = localParts().date;
	const id = runHabitId();
	const h = id ? getHabit(id) : undefined;
	return {
		train: trainingPage(),
		today,
		// De serie se empieza el sábado que viene, con la salida larga
		firstDay: addDays(today, (5 - weekdayOf(today) + 7) % 7),
		needs: { cero: weeksNeeded('cero'), '5k': weeksNeeded('5k'), '10k': weeksNeeded('10k') },
		hook: h?.webhook_token ? `${config.origin}/api/hooks/habit/${h.webhook_token}` : null
	};
}
