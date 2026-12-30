// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error, json } from '@sveltejs/kit';
import { body, errMsg } from '#lib/server/http.ts';
import { deleteMedia, updateMedia } from '#lib/server/ocio.ts';

/** Solo lo que cambia: página, estado, nota, datos… */
export async function PATCH({ params, request }) {
	const b = await body(request);
	try {
		updateMedia(Number(params.id), b);
	} catch (e) {
		error(400, errMsg(e));
	}
	return json({ ok: true });
}

export function DELETE({ params }) {
	deleteMedia(Number(params.id));
	return json({ ok: true });
}
