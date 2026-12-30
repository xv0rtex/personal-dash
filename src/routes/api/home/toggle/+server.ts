// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error, json } from '@sveltejs/kit';
import { setEntity, toggleEntity } from '#lib/server/integrations/homeassistant.ts';
import { body, errMsg, str } from '#lib/server/http.ts';

// { entityId, on }: enciende/apaga y devuelve el estado real. Sin `on`, alterna.
export async function POST({ request }) {
	const b = await body(request);
	const id = str(b.entityId, 120);
	try {
		if (typeof b.on === 'boolean') return json({ ok: true, entity: await setEntity(id, b.on) });
		await toggleEntity(id);
		return json({ ok: true, entity: null });
	} catch (e) {
		error(400, errMsg(e));
	}
}
