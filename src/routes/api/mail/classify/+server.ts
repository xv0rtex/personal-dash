// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error, json } from '@sveltejs/kit';
import { classifyNew } from '#lib/server/mail-classify.ts';
import { invalidate } from '#lib/server/cache.ts';
import { errMsg } from '#lib/server/http.ts';

// «Clasificar ahora»: lo que haya llegado sin etiqueta (no espera a la siguiente ronda)
export async function POST() {
	try {
		const r = await classifyNew();
		invalidate('mail:list:');
		return json(r);
	} catch (e) {
		error(502, errMsg(e));
	}
}
