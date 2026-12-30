// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error, json } from '@sveltejs/kit';
import { body, errMsg } from '#lib/server/http.ts';
import { addSub, deviceLabel, listSubs, publicKey, removeSub, removeSubByEndpoint } from '#lib/server/push.ts';

// Clave pública (para suscribirse) y dispositivos con notificaciones
export function GET() {
	return json({ publicKey: publicKey(), devices: listSubs().map(({ id, label, created_at, last_ok, endpoint }) => ({ id, label, created_at, last_ok, host: new URL(endpoint).hostname })) });
}

// Este dispositivo se apunta (lo que da el navegador al aceptar el permiso)
export async function POST({ request }) {
	const b = await body<{ subscription?: { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } } }>(request);
	try {
		addSub(b.subscription ?? {}, deviceLabel(request.headers.get('user-agent')));
		return json({ ok: true });
	} catch (e) {
		error(400, errMsg(e));
	}
}

// Quitar un dispositivo (por id desde la lista, o por endpoint desde el propio dispositivo)
export async function DELETE({ request }) {
	const b = await body<{ id?: number; endpoint?: string }>(request);
	if (b.id) removeSub(Number(b.id));
	else if (b.endpoint) removeSubByEndpoint(String(b.endpoint));
	else error(400, 'Falta qué dispositivo');
	return json({ ok: true });
}
