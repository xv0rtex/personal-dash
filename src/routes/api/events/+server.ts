// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error, json } from '@sveltejs/kit';
import * as google from '#lib/server/integrations/google.ts';
import { integrations } from '#lib/server/config.ts';
import { body, errMsg, isDate, isHHMM, str } from '#lib/server/http.ts';

const guard = () => {
	if (!integrations.google() || !google.isConnected()) error(503, 'Google Calendar no está conectado');
};

function parse(b: Record<string, unknown>): google.EventInput {
	const title = str(b.title, 200);
	if (!title) error(400, 'El evento necesita título');
	if (!isDate(b.date)) error(400, 'Fecha no válida');
	const start = isHHMM(b.start) ? b.start : undefined;
	const end = start && isHHMM(b.end) ? b.end : undefined;
	return {
		title,
		date: b.date,
		start,
		end,
		location: str(b.location, 200) || undefined,
		description: str(b.description, 2000) || undefined,
		calendarId: str(b.calendarId, 200) || undefined
	};
}

/** Los calendarios en los que se puede crear (y cuál es el predeterminado). */
export async function GET() {
	guard();
	try {
		return json(await google.eventCalendars());
	} catch (e) {
		error(500, errMsg(e));
	}
}

export async function POST({ request }) {
	guard();
	const input = parse(await body(request));
	try {
		return json(await google.createEvent(input));
	} catch (e) {
		error(500, errMsg(e));
	}
}

export async function PATCH({ request }) {
	guard();
	const b = await body(request);
	const input = parse(b);
	try {
		let cal = str(b.calendarId, 200);
		const id = str(b.id, 200);
		// Cambiar de calendario: primero se mueve y luego se edita allí
		const to = str(b.toCalendarId, 200);
		if (to && to !== cal) {
			const [from, dest] = await Promise.all([cal === 'primary' ? google.resolveCalendar('primary') : cal, google.resolveCalendar(to)]);
			if (from !== dest) {
				await google.moveEvent(cal, id, dest);
				cal = dest;
			}
		}
		await google.updateEvent(cal, id, input);
		return json({ ok: true, calendarId: cal });
	} catch (e) {
		error(500, errMsg(e));
	}
}

export async function DELETE({ request }) {
	guard();
	const b = await body(request);
	try {
		await google.deleteEvent(str(b.calendarId, 200), str(b.id, 200));
		return json({ ok: true });
	} catch (e) {
		error(500, errMsg(e));
	}
}
