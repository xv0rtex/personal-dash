// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error, json } from '@sveltejs/kit';
import { deleteEntry, requireOpen, saveEntry } from '#lib/server/diario.ts';
import { body, errMsg } from '#lib/server/http.ts';

/** { text, score }: los dos opcionales, pero algo tiene que haber */
export async function PUT({ params, request, locals }) {
	requireOpen(locals);
	const b = await body(request);
	try {
		saveEntry(params.date, b);
	} catch (e) {
		error(400, errMsg(e));
	}
	return json({ ok: true });
}

export function DELETE({ params, locals }) {
	requireOpen(locals);
	deleteEntry(params.date);
	return json({ ok: true });
}
