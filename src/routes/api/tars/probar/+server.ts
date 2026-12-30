// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error, json } from '@sveltejs/kit';
import { body, errMsg } from '#lib/server/http.ts';
import { TRY, tryNow } from '#lib/server/tars.ts';

// Que TARS te escriba ahora, sin esperar a su hora
export async function POST({ request }) {
	const { what } = await body<{ what?: keyof typeof TRY }>(request);
	if (!what || !Object.hasOwn(TRY, what)) error(400, 'No sé qué probar');
	try {
		const n = await tryNow(what);
		return json({ title: n?.title ?? null, body: n?.body ?? null });
	} catch (e) {
		error(400, errMsg(e));
	}
}
