// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Regalos: todo (GET) y un regalo nuevo (POST; con person_name crea la persona si no existe)
import { error, json } from '@sveltejs/kit';
import { body } from '#lib/server/http.ts';
import { feature } from '#lib/server/features.ts';
import { addGift, addPerson, listEvents, listGifts, listPeople, restoreGift, upcomingOccasions, type Gift } from '#lib/server/gifts.ts';

const guard = () => {
	if (!feature('regalos')) error(404, 'Regalos está apagado');
};

export function GET() {
	guard();
	return json({ people: listPeople(), gifts: listGifts(), occasions: upcomingOccasions(120), events: listEvents() });
}

export async function POST({ request }) {
	guard();
	const b = await body<Record<string, unknown>>(request);
	try {
		if (b.restore) {
			restoreGift(b.restore as Gift);
			return json({ ok: true });
		}
		if (!b.person_id && typeof b.person_name === 'string' && b.person_name.trim()) b.person_id = addPerson({ name: b.person_name }).id;
		return json(addGift(b));
	} catch (e) {
		error(400, e instanceof Error ? e.message : String(e));
	}
}
