// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error, json } from '@sveltejs/kit';
import { errMsg } from '#lib/server/http.ts';
import { readJpeg } from '#lib/server/photo.ts';
import { saveCover } from '#lib/server/ocio.ts';

/** Tu foto como portada. Verla: /api/ocio/caratula?f=foto:… Quitarla: PATCH con poster '' */
export async function POST({ params, request }) {
	const buf = await readJpeg(request);
	try {
		saveCover(Number(params.id), buf);
	} catch (e) {
		error(400, errMsg(e));
	}
	return json({ ok: true });
}
