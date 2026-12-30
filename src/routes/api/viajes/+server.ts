// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error, json } from '@sveltejs/kit';
import { integrations } from '#lib/server/config.ts';
import { body, errMsg } from '#lib/server/http.ts';
import { addTrip } from '#lib/server/integrations/tripvault.ts';

export async function POST({ request }) {
	if (!integrations.tripvault()) error(400, 'Falta conectar TripVault: TRIPVAULT_URL y TRIPVAULT_TOKEN en el .env');
	const b = await body(request);
	try {
		return json({ trip: await addTrip(b) });
	} catch (e) {
		error(400, errMsg(e));
	}
}
