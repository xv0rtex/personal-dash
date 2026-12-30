// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error, json } from '@sveltejs/kit';
import { saveMornings } from '#lib/server/habit-plan.ts';
import { body, errMsg } from '#lib/server/http.ts';

// Tus mañanas: a qué hora trabajas cada día y cuánto necesitas antes, para las sesiones de madrugar
export async function PUT({ request }) {
	const b = await body<Record<string, unknown>>(request);
	try {
		saveMornings(b);
	} catch (e) {
		error(400, errMsg(e));
	}
	return json({ ok: true });
}
