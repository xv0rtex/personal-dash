// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error, json } from '@sveltejs/kit';
import { body, errMsg } from '#lib/server/http.ts';
import { activeChannels, saveNotifySettings, send, type Channel, type Quiet } from '#lib/server/notify.ts';

// Guardar ajustes de avisos
export async function PUT({ request }) {
	const b = await body<{ channels?: Channel[]; hour?: string; lists?: string[] | null; enabled?: boolean; quiet?: Quiet }>(request);
	saveNotifySettings({
		channels: Array.isArray(b.channels) ? b.channels : undefined,
		hour: typeof b.hour === 'string' ? b.hour : undefined,
		lists: b.lists === null || Array.isArray(b.lists) ? b.lists : undefined,
		enabled: typeof b.enabled === 'boolean' ? b.enabled : undefined,
		quiet: b.quiet && typeof b.quiet === 'object' ? b.quiet : undefined
	});
	return json({ ok: true });
}

// Aviso de prueba por todo menos la app, que tiene la suya (/api/webpush/test)
export async function POST() {
	const channels = activeChannels().filter((c) => c !== 'app');
	if (!channels.length) error(400, 'No hay ningún canal de avisos activo');
	try {
		const sent = await send({ kind: 'otro', group: 'prueba', title: 'Prueba', body: 'Si lees esto, los avisos del dashboard te llegan bien.', timed: true, ttlMin: 10 }, channels, { retry: false });
		return json({ sent });
	} catch (e) {
		error(500, errMsg(e));
	}
}
