// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error, json } from '@sveltejs/kit';
import { credentialCount, rateLimited, registrationOptions, setupTokenMatches } from '#lib/server/auth.ts';
import { body, str, clientIp } from '#lib/server/http.ts';

export async function POST({ request, cookies, locals, getClientAddress }) {
	if (rateLimited('reg:' + clientIp(getClientAddress, request))) error(429, 'Demasiados intentos');
	const { token, key } = await body<{ token?: string; key?: boolean }>(request);
	// Las llaves de seguridad (plan B) solo se añaden desde una sesión abierta
	if (key === true && !locals.session) error(403, 'Entra primero para añadir una llave de seguridad');
	// Se puede registrar si: ya hay sesión (añadir otra passkey) o se aporta el SETUP_TOKEN
	// (primera vez o recuperación). Sin token y sin sesión, nunca.
	if (!locals.session && !setupTokenMatches(str(token, 200))) {
		error(403, credentialCount() === 0 ? 'Introduce el token de configuración' : 'Token no válido');
	}
	return json(await registrationOptions(cookies, key === true ? 'key' : 'passkey'));
}
