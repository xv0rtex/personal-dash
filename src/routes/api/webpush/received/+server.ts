// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { json } from '@sveltejs/kit';
import { body, str } from '#lib/server/http.ts';
import { ackReceived } from '#lib/server/push.ts';

// El dispositivo confirma que le ha llegado la prueba (lo llama el service worker)
export async function POST({ request }) {
	ackReceived(str((await body<{ ack?: string }>(request)).ack, 40));
	return json({ ok: true });
}
