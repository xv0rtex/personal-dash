// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Calendario de Google donde van las fechas de los proyectos (entregas y pasos).
//   GET → { calendarId, events, error }
//   PUT { calendarId }  ('' = no copiarlas; quita las que había)
//   PUT { uniToUni }    (los proyectos de la uni, a su calendario)
import { error, json } from '@sveltejs/kit';
import { body, errMsg } from '#lib/server/http.ts';
import { projectCalendarStatus, setProjectCalendar, setUniToUniCalendar, syncProjectCalendar } from '#lib/server/projectcal.ts';
import { writableCalendars } from '#lib/server/integrations/google.ts';

export function GET() {
	return json(projectCalendarStatus());
}

export async function PUT({ request }) {
	const b = await body(request);
	if (typeof b.uniToUni === 'boolean' && b.calendarId === undefined) {
		setUniToUniCalendar(b.uniToUni);
		try {
			const r = await syncProjectCalendar(true);
			return json({ ...projectCalendarStatus(), result: r });
		} catch (e) {
			error(400, errMsg(e));
		}
	}
	const id = typeof b.calendarId === 'string' ? b.calendarId : '';
	try {
		if (id && !(await writableCalendars()).some((c) => c.id === id)) throw new Error('No puedes escribir en ese calendario');
		setProjectCalendar(id);
		const r = await syncProjectCalendar(true);
		return json({ ...projectCalendarStatus(), result: r });
	} catch (e) {
		error(400, errMsg(e));
	}
}
