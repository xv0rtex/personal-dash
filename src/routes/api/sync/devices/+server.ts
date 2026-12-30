// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error, json } from '@sveltejs/kit';
import { addDevice, dismissPending, forgetPairedCache, removeDevice } from '#lib/server/sync.ts';
import { body, errMsg, str } from '#lib/server/http.ts';

/** Vincular tu Mac: { id, name? } (el que ha pedido conectarse o uno que pegas) */
export async function POST({ request }) {
	const b = await body(request);
	try {
		await addDevice(str(b.id, 80), str(b.name, 60));
		forgetPairedCache();
		return json({ ok: true });
	} catch (e) {
		error(400, errMsg(e));
	}
}

/** Desvincular { id } o rechazar uno que lo ha pedido { id, pending: true } */
export async function DELETE({ request }) {
	const b = await body(request);
	try {
		if (b.pending) await dismissPending(str(b.id, 80));
		else await removeDevice(str(b.id, 80));
		forgetPairedCache();
		return json({ ok: true });
	} catch (e) {
		error(400, errMsg(e));
	}
}
