// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error } from '@sveltejs/kit';
import { feature } from '#lib/server/features.ts';
import { listEvents, listGifts, listPeople, upcomingOccasions } from '#lib/server/gifts.ts';

export function load() {
	if (!feature('regalos')) error(404, 'Regalos está apagado (Ajustes › Funciones)');
	return { people: listPeople(), gifts: listGifts(), occasions: upcomingOccasions(120), events: listEvents() };
}
