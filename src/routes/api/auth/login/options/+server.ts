// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error, json } from '@sveltejs/kit';
import { clientIp } from '#lib/server/http.ts';
import { authenticationOptions, rateLimited } from '#lib/server/auth.ts';

/** { key: true }: entrar con una llave de seguridad U2F (el Flipper) en vez de con passkey */
export async function POST({ request, cookies, getClientAddress }) {
	if (rateLimited('auth:' + clientIp(getClientAddress, request), 20)) error(429, 'Demasiados intentos');
	const b = await request.json().catch(() => ({}));
	try {
		return json(await authenticationOptions(cookies, b?.key === true ? 'key' : 'passkey'));
	} catch (e) {
		error(400, e instanceof Error ? e.message : String(e));
	}
}
