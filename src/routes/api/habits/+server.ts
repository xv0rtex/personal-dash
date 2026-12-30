// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { json } from '@sveltejs/kit';
import { createHabit } from '#lib/server/habits.ts';
import { parseHabit } from '#lib/server/habit-input.ts';
import { body } from '#lib/server/http.ts';

export async function POST({ request }) {
	return json({ id: createHabit(parseHabit(await body(request))) });
}
