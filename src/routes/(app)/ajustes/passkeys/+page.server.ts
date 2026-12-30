// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { listCredentials, listSessions } from '#lib/server/auth.ts';
import { config } from '#lib/server/config.ts';

export function load({ locals }) {
	return { creds: listCredentials(), sessions: listSessions(locals.session?.id ?? null), days: config.sessionDays, maxDays: config.sessionMaxDays };
}
