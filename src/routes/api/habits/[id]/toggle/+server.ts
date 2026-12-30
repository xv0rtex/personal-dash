// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error, json } from '@sveltejs/kit';
import { toggleToday } from '#lib/server/habits.ts';
import { errMsg } from '#lib/server/http.ts';

export function POST({ params }) {
	try {
		return json(toggleToday(Number(params.id)));
	} catch (e) {
		error(400, errMsg(e));
	}
}
