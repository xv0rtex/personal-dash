// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { json } from '@sveltejs/kit';
import { db } from '#lib/server/db.ts';

// Para el healthcheck de Docker. No expone nada.
export function GET() {
	db.prepare('SELECT 1').get();
	return json({ ok: true });
}
