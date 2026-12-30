// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error, json } from '@sveltejs/kit';
import { deleteAccount, updateAccount, type AccountInput } from '#lib/server/mail.ts';
import { body, errMsg } from '#lib/server/http.ts';

export async function PUT({ params, request }) {
	const b = await body<Partial<AccountInput>>(request);
	try {
		return json({ account: await updateAccount(Number(params.id), b) });
	} catch (e) {
		error(400, errMsg(e));
	}
}

export async function DELETE({ params }) {
	await deleteAccount(Number(params.id));
	return json({ ok: true });
}
