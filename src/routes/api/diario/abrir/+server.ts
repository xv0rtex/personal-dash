// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Abrir y cerrar el diario. Hace falta la sesión (hooks) y, además, la passkey otra vez.
import { error, json } from '@sveltejs/kit';
import type { AuthenticationResponseJSON } from '@simplewebauthn/server';
import { diaryOptions, rateLimited, verifyDiaryPasskey } from '#lib/server/auth.ts';
import { closeDiary, openDiary } from '#lib/server/diario.ts';
import { encryptionReady } from '#lib/server/secret.ts';
import { body, clientIp, errMsg } from '#lib/server/http.ts';

export async function POST({ request, cookies, getClientAddress }) {
	if (rateLimited('diary:' + clientIp(getClientAddress, request), 20)) error(429, 'Demasiados intentos');
	if (!encryptionReady()) error(400, 'Falta ENCRYPTION_KEY en el .env');
	return json(await diaryOptions(cookies));
}

export async function PUT({ request, cookies, locals, getClientAddress }) {
	if (rateLimited('diary:' + clientIp(getClientAddress, request), 20)) error(429, 'Demasiados intentos');
	const { response } = await body<{ response: AuthenticationResponseJSON }>(request);
	try {
		await verifyDiaryPasskey(cookies, response);
	} catch (e) {
		error(400, errMsg(e));
	}
	openDiary(locals.session!.id);
	return json({ ok: true });
}

export function DELETE({ locals }) {
	closeDiary(locals.session!.id);
	return json({ ok: true });
}
