// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error, json } from '@sveltejs/kit';
import { createTrip, deleteTrip, MODES, seriesInfo, updateTrip, type Mode, type TripInput } from '#lib/server/trips.ts';
import { body, errMsg, isDate, isHHMM, str } from '#lib/server/http.ts';

function tripInput(b: Record<string, unknown>): TripInput {
	const title = str(b.title, 80);
	const destination = str(b.destination, 200);
	if (!title || !destination) error(400, 'Pon un nombre y un destino');
	if (!isDate(b.date)) error(400, 'Fecha no válida');
	const anchor = b.anchor === 'leave' ? 'leave' : 'arrive';
	if (!isHHMM(b.arrive)) error(400, anchor === 'leave' ? 'Hora de salida no válida' : 'Hora de llegada no válida');
	const mode = MODES.includes(b.mode as Mode) ? (b.mode as Mode) : 'transit';
	const lead = b.lead === null || b.lead === undefined || b.lead === '' ? null : Math.round(Number(b.lead));
	if (lead !== null && !(lead > 0 && lead < 600)) error(400, 'La antelación tiene que estar entre 1 y 599 min');
	const weekdays = Array.isArray(b.weekdays) ? b.weekdays.map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6) : [];
	return {
		title,
		destination,
		date: b.date,
		anchor,
		arrive: b.arrive,
		end: isHHMM(b.end) ? b.end : null,
		mode,
		lead: anchor === 'leave' ? null : lead,
		from: str(b.from, 200) || null,
		weekdays: weekdays.length ? weekdays : undefined,
		until: isDate(b.until) ? b.until : null
	};
}

/** ?series=<id>: cómo se repite una serie (para editarla) */
export async function GET({ url }) {
	const id = str(url.searchParams.get('series'), 300);
	if (!id) error(400, 'Falta la serie');
	try {
		const info = await seriesInfo(id);
		if (!info) error(404, 'No es una serie');
		return json(info);
	} catch (e) {
		if (e && typeof e === 'object' && 'status' in e) throw e;
		error(500, errMsg(e));
	}
}

export async function POST({ request }) {
	const input = tripInput(await body(request));
	try {
		return json(await createTrip(input));
	} catch (e) {
		error(500, errMsg(e));
	}
}

/** { id, seriesId?, scope: 'one' | 'all', ...lo mismo que al crear } */
export async function PATCH({ request }) {
	const b = await body(request);
	const id = str(b.id, 300);
	if (!id) error(400, 'Falta el id');
	const input = tripInput(b);
	try {
		await updateTrip(id, str(b.seriesId, 300) || null, b.scope === 'all' ? 'all' : 'one', input);
		return json({ ok: true });
	} catch (e) {
		error(500, errMsg(e));
	}
}

export async function DELETE({ request }) {
	const b = await body(request);
	const id = str(b.id, 300);
	if (!id) error(400, 'Falta el id');
	try {
		await deleteTrip(id, str(b.seriesId, 300) || null, b.scope === 'all' ? 'all' : 'one');
		return json({ ok: true });
	} catch (e) {
		error(500, errMsg(e));
	}
}
