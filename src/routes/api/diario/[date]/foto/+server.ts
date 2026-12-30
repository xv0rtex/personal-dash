// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error, json } from '@sveltejs/kit';
import { addPhoto, requireOpen } from '#lib/server/diario.ts';
import { errMsg } from '#lib/server/http.ts';
import { readJpeg } from '#lib/server/photo.ts';

export async function POST({ params, request, locals }) {
	requireOpen(locals);
	const jpeg = await readJpeg(request);
	try {
		return json({ id: addPhoto(params.date, jpeg) });
	} catch (e) {
		error(400, errMsg(e));
	}
}
