// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error, json } from '@sveltejs/kit';
import { deletePhoto, readPhoto, requireOpen } from '#lib/server/diario.ts';

export function GET({ params, locals }) {
	requireOpen(locals);
	const jpeg = readPhoto(params.id);
	if (!jpeg) error(404);
	return new Response(new Uint8Array(jpeg), { headers: { 'content-type': 'image/jpeg' } });
}

export function DELETE({ params, locals }) {
	requireOpen(locals);
	deletePhoto(params.id);
	return json({ ok: true });
}
