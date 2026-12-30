// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Avisos de un proyecto: «el lunes a las 10 avísame de seguir con el TFG».
import { error, json } from '@sveltejs/kit';
import { addReminder, deleteReminder, getProject, getReminder, listReminders, restoreReminder, type ProjectReminder } from '#lib/server/projects.ts';
import { body, errMsg } from '#lib/server/http.ts';
import { localToDate } from '#lib/time.ts';

function project(params: { id: string }) {
	const id = Number(params.id);
	if (!Number.isInteger(id) || !getProject(id)) error(404, 'Ese proyecto ya no existe');
	return id;
}

export function GET({ params }) {
	return json(listReminders(project(params)));
}

export async function POST({ params, request }) {
	const id = project(params);
	const b = await body(request);
	try {
		if (b.restore && typeof b.restore === 'object') {
			const r = b.restore as ProjectReminder;
			if (r.project_id !== id) error(400, 'No es de este proyecto');
			restoreReminder(r);
			return json(getReminder(r.id));
		}
		// La hora llega como día y hora de Madrid («2026-10-13», «10:00») o como instante
		let at = Number(b.at);
		if (typeof b.date === 'string' && typeof b.time === 'string') {
			if (!/^\d{4}-\d{2}-\d{2}$/.test(b.date) || !/^\d{1,2}:\d{2}$/.test(b.time)) throw new Error('Fecha u hora no válidas');
			at = localToDate(b.date, b.time.padStart(5, '0')).getTime();
		}
		return json(
			addReminder(id, { at, text: typeof b.text === 'string' ? b.text : null, call: b.call === true, item_id: b.item_id ? Number(b.item_id) : null })
		);
	} catch (e) {
		if (e && typeof e === 'object' && 'status' in e) throw e;
		error(400, errMsg(e));
	}
}

export async function DELETE({ params, request }) {
	const id = project(params);
	const b = await body(request);
	const r = getReminder(Number(b.reminder_id));
	if (!r || r.project_id !== id) error(404, 'Ese aviso ya no existe');
	return json({ deleted: deleteReminder(r.id) });
}
