// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error, json } from '@sveltejs/kit';
import { body, errMsg } from '#lib/server/http.ts';
import { addMedia } from '#lib/server/ocio.ts';

export async function POST({ request }) {
	const b = await body(request);
	try {
		return json({ id: addMedia(b).id });
	} catch (e) {
		error(400, errMsg(e));
	}
}
