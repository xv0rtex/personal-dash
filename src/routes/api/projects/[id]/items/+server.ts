// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Pasos y diario de un proyecto.
import { error, json } from '@sveltejs/kit';
import { addItem, deleteItem, getItem, getProject, restoreItem, updateItem, type ItemKind, type ProjectItem } from '#lib/server/projects.ts';
import { body, errMsg } from '#lib/server/http.ts';
import { localToDate } from '#lib/time.ts';

function project(params: { id: string }) {
	const id = Number(params.id);
	if (!Number.isInteger(id) || !getProject(id)) error(404, 'Ese proyecto ya no existe');
	return id;
}

function mine(projectId: number, itemId: unknown) {
	const it = getItem(Number(itemId));
	if (!it || it.project_id !== projectId) error(404, 'Eso ya no existe');
	return it;
}

export async function POST({ params, request }) {
	const id = project(params);
	const b = await body(request);
	try {
		// Deshacer un borrado: vuelve tal cual estaba
		if (b.restore && typeof b.restore === 'object') {
			const it = b.restore as ProjectItem;
			if (it.project_id !== id) error(400, 'No es de este proyecto');
			restoreItem(it);
			return json(getItem(it.id));
		}
		return json(addItem(id, String(b.kind) as ItemKind, String(b.text ?? ''), typeof b.due === 'string' ? b.due : null, typeof b.phase_id === 'number' ? b.phase_id : null));
	} catch (e) {
		error(400, errMsg(e));
	}
}

export async function PATCH({ params, request }) {
	const id = project(params);
	const b = await body(request);
	const it = mine(id, b.item_id);
	try {
		// Fecha y hora de un apunte del diario, en hora de Madrid: { date: 'YYYY-MM-DD', time: 'HH:MM' }
		let created_at: number | undefined;
		if (b.at !== undefined) {
			const at = b.at as { date?: unknown; time?: unknown };
			const date = String(at?.date ?? '');
			const time = String(at?.time ?? '');
			if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new Error('Fecha u hora no válida');
			created_at = localToDate(date, time).getTime();
			if (!Number.isFinite(created_at)) throw new Error('Fecha no válida');
		}
		return json(
			updateItem(it.id, {
				text: typeof b.text === 'string' ? b.text : undefined,
				done: typeof b.done === 'boolean' ? b.done : undefined,
				position: typeof b.position === 'number' ? b.position : undefined,
				due: typeof b.due === 'string' || b.due === null ? (b.due as string | null) : undefined,
				phase_id: typeof b.phase_id === 'number' || b.phase_id === null ? (b.phase_id as number | null) : undefined,
				created_at
			})
		);
	} catch (e) {
		error(400, errMsg(e));
	}
}

export async function DELETE({ params, request }) {
	const id = project(params);
	const b = await body(request);
	const it = mine(id, b.item_id);
	return json({ deleted: deleteItem(it.id) });
}
