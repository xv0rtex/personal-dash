// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error, json } from '@sveltejs/kit';
import { ackedOf, listSubs, testPush } from '#lib/server/push.ts';

// Prueba solo por la app (sin pasar por Telegram). Dice, por dispositivo, si el servicio la ha aceptado
export async function POST() {
	if (!listSubs().length) error(400, 'Ningún dispositivo tiene las notificaciones activadas');
	return json({ devices: await testPush() });
}

// Cuáles han confirmado que la han recibido
export function GET({ url }) {
	return json({ received: ackedOf(url.searchParams.getAll('ack').slice(0, 20)) });
}
