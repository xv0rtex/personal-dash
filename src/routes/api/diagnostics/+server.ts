// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { json } from '@sveltejs/kit';
import { runChecks } from '#lib/server/diagnostics.ts';
import { clearErrors, recentErrors } from '#lib/server/errlog.ts';

export const GET = async ({ url }) => json({ checks: await runChecks(url.origin), errors: recentErrors(), at: Date.now() });

// Vaciar la lista de errores recientes
export function DELETE() {
	clearErrors();
	return json({ ok: true });
}
