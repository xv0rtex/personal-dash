// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { json } from '@sveltejs/kit';
import { disconnect } from '#lib/server/integrations/google.ts';

export function POST() {
	disconnect();
	return json({ ok: true });
}
