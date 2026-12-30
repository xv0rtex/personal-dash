// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error, json } from '@sveltejs/kit';
import { body } from '#lib/server/http.ts';
import { saveRoutineWeek } from '#lib/server/gym.ts';
import { parseWeek } from '#lib/server/gym-rules.ts';

/** Qué rutina toca cada día: siete textos, lunes primero */
export async function PUT({ request }) {
	const w = parseWeek((await body(request)).week);
	if (!w) error(400, 'Faltan días');
	saveRoutineWeek(w);
	return json({ ok: true });
}
