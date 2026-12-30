// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// GET /api/v1 → quién eres (para comprobar el token desde la app)
import { v1 } from '#lib/server/api-v1.ts';

export const GET = v1(null, ({ locals }) => ({
	ok: true,
	token: { name: locals.apiToken!.name, scopes: locals.apiToken!.scopes },
	server_time: new Date().toISOString()
}));
