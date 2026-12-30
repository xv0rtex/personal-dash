// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error, json } from '@sveltejs/kit';
import { body, errMsg } from '#lib/server/http.ts';
import { setLive, testLive } from '#lib/server/live.ts';

// Ajustes › Avisos › En la pantalla bloqueada
export async function PUT({ request }) {
	const b = await body(request);
	for (const k of ['foco', 'entreno'] as const) if (typeof b[k] === 'boolean') setLive(k, b[k]);
	return json({ ok: true });
}

export async function POST() {
	try {
		await testLive();
	} catch (e) {
		error(400, errMsg(e));
	}
	return json({ ok: true });
}
