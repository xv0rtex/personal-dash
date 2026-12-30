// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// El botón de subir .ics del calendario (con tu sesión): lo mismo que /api/v1/push.
import { error, json } from '@sveltejs/kit';
import { pushIcs } from '#lib/server/ics-push.ts';
import { errMsg } from '#lib/server/http.ts';

export async function POST({ request }) {
	const buf = await request.arrayBuffer();
	if (!buf.byteLength) error(400, 'Vacío');
	if (buf.byteLength > 15 * 1024 * 1024) error(413, 'Demasiado grande');
	try {
		return json({ ok: true, ...(await pushIcs(new TextDecoder().decode(buf))) });
	} catch (e) {
		error(400, errMsg(e));
	}
}
