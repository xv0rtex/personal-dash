// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Entrar con usuario y contraseña (los del .env).
import { error, json } from '@sveltejs/kit';
import { createSession } from '#lib/server/auth.ts';
import { body, clientIp } from '#lib/server/http.ts';
import { checkPassword, clearFailures, lockedFor, noteFailure, passwordLoginEnabled } from '#lib/server/password.ts';
import { canNotify, send } from '#lib/server/notify.ts';

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

function notice(title: string, body: string) {
	if (canNotify()) send({ kind: 'seguridad', group: `acceso:${title}`, title, body, path: '/ajustes', important: true }).catch((e) => console.error('[login]', e));
}

export async function POST({ request, cookies, getClientAddress }) {
	if (!passwordLoginEnabled()) error(404, 'El login con contraseña no está activado');
	const ip = clientIp(getClientAddress, request);
	const checkLock = () => {
		const wait = lockedFor(ip);
		if (wait) error(429, `Demasiados intentos. Prueba dentro de ${wait} min o entra con la passkey.`);
	};
	checkLock();

	const b = await body<{ username?: unknown; password?: unknown }>(request);
	// Otra vez: mientras llegaba el cuerpo han podido fallar otros. Si no, bastaría con abrir muchas
	// peticiones a la vez para probar contraseñas sin tope. De aquí a apuntar el fallo no hay esperas.
	checkLock();
	const user = typeof b.username === 'string' ? b.username : '';
	const pass = typeof b.password === 'string' ? b.password : '';
	const ua = request.headers.get('user-agent');

	if (user && pass && checkPassword(user, pass)) {
		clearFailures(ip);
		createSession(cookies, null, ua);
		console.log(`[login] entrada con contraseña desde ${ip}`);
		notice('Has entrado con contraseña', `Desde ${ip}${ua ? ` · ${ua.slice(0, 90)}` : ''}. Si no has sido tú, cambia LOGIN_PASSWORD_HASH y reinicia.`);
		return json({ ok: true });
	}

	const locked = noteFailure(ip);
	console.warn(`[login] contraseña incorrecta desde ${ip}`);
	if (locked === 'ip') notice('Intentos de entrar con contraseña', `5 fallos seguidos desde ${ip}. Esa IP queda bloqueada 15 min.`);
	if (locked === 'global') notice('Login con contraseña bloqueado', 'Demasiados fallos en poco tiempo. Bloqueado 15 min para todos; la passkey sigue funcionando.');
	await pause(400 + Math.random() * 400);
	error(401, 'Usuario o contraseña incorrectos');
}
