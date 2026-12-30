// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { json } from '@sveltejs/kit';
import { setSetting } from '#lib/server/db.ts';
import { body } from '#lib/server/http.ts';

/** La bienvenida: { done: true } al terminarla (o saltarla), { done: false } para volver a verla */
export async function PUT({ request }) {
	const b = await body<{ done?: boolean }>(request);
	setSetting('setup.done', b.done === false ? '0' : '1');
	return json({ ok: true });
}
