// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { json } from '@sveltejs/kit';
import { deleteRule } from '#lib/server/mail-labels.ts';

export function DELETE({ params }) {
	deleteRule(Number(params.id));
	return json({ ok: true });
}
