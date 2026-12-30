// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { json } from '@sveltejs/kit';
import { destroySession } from '#lib/server/auth.ts';

export function POST({ cookies }) {
	destroySession(cookies);
	return json({ ok: true });
}
