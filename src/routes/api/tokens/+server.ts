// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Tokens de apps (desde Ajustes, con sesión): crear y revocar.
import { error, json } from '@sveltejs/kit';
import { body, errMsg } from '#lib/server/http.ts';
import { createToken, revokeToken } from '#lib/server/apitokens.ts';

export async function POST({ request }) {
	const b = await body(request);
	try {
		return json(createToken(String(b.name ?? ''), Array.isArray(b.scopes) ? b.scopes.map(String) : []));
	} catch (e) {
		error(400, errMsg(e));
	}
}

export async function DELETE({ request }) {
	const b = await body(request);
	const id = Number(b.id);
	if (!Number.isInteger(id)) error(400, 'Falta el id');
	revokeToken(id);
	return json({ ok: true });
}
