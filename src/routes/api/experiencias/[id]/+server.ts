// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error, json } from '@sveltejs/kit';
import { body, errMsg } from '#lib/server/http.ts';
import { deleteExperience, updateExperience } from '#lib/server/experiencias.ts';

export async function PATCH({ params, request }) {
	const b = await body(request);
	try {
		const { warning } = await updateExperience(Number(params.id), b);
		return json({ ok: true, warning });
	} catch (e) {
		error(400, errMsg(e));
	}
}

export async function DELETE({ params }) {
	try {
		await deleteExperience(Number(params.id));
	} catch (e) {
		error(400, errMsg(e));
	}
	return json({ ok: true });
}
