// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error, json } from '@sveltejs/kit';
import { addCountdown, removeCountdown } from '#lib/server/countdowns.ts';
import { body, isDate, str } from '#lib/server/http.ts';

export async function POST({ request }) {
	const b = await body(request);
	const label = str(b.label, 60);
	if (!label || !isDate(b.date)) error(400, 'Faltan datos');
	return json({ id: addCountdown(label, b.date) });
}

export async function DELETE({ request }) {
	const b = await body(request);
	removeCountdown(Number(b.id));
	return json({ ok: true });
}
