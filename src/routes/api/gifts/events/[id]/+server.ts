// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error, json } from '@sveltejs/kit';
import { body } from '#lib/server/http.ts';
import { feature } from '#lib/server/features.ts';
import { deleteEvent, updateEvent } from '#lib/server/gifts.ts';

export async function PATCH({ params, request }) {
	if (!feature('regalos')) error(404);
	try {
		return json(updateEvent(Number(params.id), await body(request)));
	} catch (e) {
		error(400, e instanceof Error ? e.message : String(e));
	}
}

export function DELETE({ params }) {
	if (!feature('regalos')) error(404);
	deleteEvent(Number(params.id));
	return json({ ok: true });
}
