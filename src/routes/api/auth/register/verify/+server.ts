// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error, json } from '@sveltejs/kit';
import { createSession, rateLimited, setupTokenMatches, verifyRegistration } from '#lib/server/auth.ts';
import { body, errMsg, str, clientIp } from '#lib/server/http.ts';
import type { RegistrationResponseJSON } from '@simplewebauthn/server';

export async function POST({ request, cookies, locals, getClientAddress }) {
	if (rateLimited('reg:' + clientIp(getClientAddress, request))) error(429, 'Demasiados intentos');
	const data = await body<{ response: RegistrationResponseJSON; name?: string; token?: string }>(request);
	if (!locals.session && !setupTokenMatches(str(data.token, 200))) error(403, 'Token no válido');
	try {
		const name = str(data.name, 60) || 'Passkey';
		const id = await verifyRegistration(cookies, data.response, name);
		if (!locals.session) createSession(cookies, id, request.headers.get('user-agent'));
		// Cada passkey nueva, avisada (también por Telegram): si no has sido tú, lo ves al momento
		void import('#lib/server/notify.ts')
			.then(({ criticalChannels, send }) =>
				send(
					{
						kind: 'seguridad',
						title: 'Passkey nueva en el dashboard',
						body: `«${name}»${locals.session ? '' : ' (con el token de configuración)'}, desde ${(request.headers.get('user-agent') ?? 'un navegador').slice(0, 120)}. Si no has sido tú, bórrala en Ajustes › Passkeys.`,
						path: '/ajustes/passkeys',
						important: true
					},
					criticalChannels()
				)
			)
			.catch(() => {});
		return json({ ok: true });
	} catch (e) {
		error(400, errMsg(e));
	}
}
