// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error, json } from '@sveltejs/kit';
import { deleteCredential, renameCredential } from '#lib/server/auth.ts';
import { body, errMsg, str } from '#lib/server/http.ts';

export async function PATCH({ params, request }) {
	const b = await body(request);
	const name = str(b.name, 60);
	if (!name) error(400, 'Ponle un nombre');
	renameCredential(params.id, name);
	return json({ ok: true });
}

export function DELETE({ params }) {
	try {
		deleteCredential(params.id);
		return json({ ok: true });
	} catch (e) {
		error(400, errMsg(e));
	}
}
