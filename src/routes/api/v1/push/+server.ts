// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// POST /api/v1/push (token con el permiso «push»): sube un .ics y lo que traiga va al calendario
// de PUSH_CALENDAR_ID. El cuerpo es el archivo tal cual, o un formulario con el archivo.
// Lo repetido (mismo UID) no se duplica; solo entra lo nuevo y lo que haya cambiado.
// Responde { ok, total, added, updated, removed, skipped, errors }.
import { ApiError, v1 } from '#lib/server/api-v1.ts';
import { pushIcs } from '#lib/server/ics-push.ts';

const MAX = 15 * 1024 * 1024;

export const POST = v1('push', async ({ request }) => {
	let text = '';
	if ((request.headers.get('content-type') ?? '').includes('multipart/form-data')) {
		const form = await request.formData();
		const f = [...form.values()].find((v): v is File => v instanceof File);
		if (!f) throw new ApiError(400, 'Falta el archivo');
		if (f.size > MAX) throw new ApiError(413, 'Demasiado grande');
		text = await f.text();
	} else {
		const buf = await request.arrayBuffer();
		if (buf.byteLength > MAX) throw new ApiError(413, 'Demasiado grande');
		text = new TextDecoder().decode(buf);
	}
	if (!text.trim()) throw new ApiError(400, 'Vacío');
	try {
		return { ok: true, ...(await pushIcs(text)) };
	} catch (e) {
		throw new ApiError(400, e instanceof Error ? e.message : String(e));
	}
});
