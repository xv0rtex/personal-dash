// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error, json } from '@sveltejs/kit';
import { body, errMsg } from '#lib/server/http.ts';
import { extendFocus, startFocus, stopFocus } from '#lib/server/focus.ts';

const run = <T>(fn: () => T): T => {
	try {
		return fn();
	} catch (e) {
		error(400, errMsg(e));
	}
};

/** Empezar: { subject: 'p:12' | 'h:3' | 't:lo que sea', minutes } */
export async function POST({ request }) {
	const b = await body(request);
	run(() => startFocus(b.subject, b.minutes));
	return json({ ok: true });
}

/** Diez minutos más */
export async function PATCH() {
	run(extendFocus);
	return json({ ok: true });
}

/** Terminar antes de tiempo: cuenta lo que lleves */
export async function DELETE() {
	return json({ minutes: run(stopFocus) });
}
