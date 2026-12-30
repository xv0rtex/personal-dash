// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error, json } from '@sveltejs/kit';
import { createSession, rateLimited, verifyAuthentication } from '#lib/server/auth.ts';
import { body, errMsg, clientIp } from '#lib/server/http.ts';
import type { AuthenticationResponseJSON } from '@simplewebauthn/server';

export async function POST({ request, cookies, getClientAddress }) {
	if (rateLimited('auth:' + clientIp(getClientAddress, request), 20)) error(429, 'Demasiados intentos');
	const { response } = await body<{ response: AuthenticationResponseJSON }>(request);
	try {
		const id = await verifyAuthentication(cookies, response);
		createSession(cookies, id, request.headers.get('user-agent'));
		return json({ ok: true });
	} catch (e) {
		error(400, errMsg(e));
	}
}
