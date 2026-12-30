// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error, json } from '@sveltejs/kit';
import { errMsg } from '#lib/server/http.ts';
import { readJpeg } from '#lib/server/photo.ts';
import { deletePhoto, getPhoto, savePhoto } from '#lib/server/experiencias.ts';

export function GET({ params }) {
	const p = getPhoto(Number(params.id));
	if (!p) error(404);
	return new Response(new Uint8Array(p.data), { headers: { 'content-type': p.type } });
}

export async function POST({ params, request }) {
	const buf = await readJpeg(request);
	try {
		savePhoto(Number(params.id), buf);
	} catch (e) {
		error(400, errMsg(e));
	}
	return json({ ok: true });
}

export function DELETE({ params }) {
	deletePhoto(Number(params.id));
	return json({ ok: true });
}
