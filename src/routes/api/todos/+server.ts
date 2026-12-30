// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error, json } from '@sveltejs/kit';
import * as rem from '#lib/server/reminders.ts';
import { body, errMsg, str } from '#lib/server/http.ts';

/** YYYY-MM-DD o YYYY-MM-DDTHH:MM; cualquier otra cosa = sin fecha. */
const parseDue = (v: unknown): string | null =>
	typeof v === 'string' && /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/.test(v) ? v : null;

// Añadir
export async function POST({ request }) {
	const b = await body(request);
	const summary = str(b.summary, 200);
	if (!summary) error(400, 'Escribe algo');
	try {
		const list = str(b.list) || rem.defaultList();
		return json({ uid: rem.addTodo(list, summary, parseDue(b.due), str(b.description, 1000) || undefined), list });
	} catch (e) {
		error(500, errMsg(e));
	}
}

// Marcar / desmarcar / renombrar
export async function PATCH({ request }) {
	const b = await body(request);
	const list = str(b.list);
	const uid = str(b.uid);
	if (!list.startsWith('todo.') || !uid) error(400, 'Faltan datos');
	try {
		if (typeof b.done === 'boolean') rem.setTodoStatus(list, uid, b.done);
		if (str(b.summary, 200)) rem.renameTodo(list, uid, str(b.summary, 200));
		if ('due' in b) rem.setTodoDue(list, uid, parseDue(b.due));
		if ('description' in b) rem.setTodoDescription(list, uid, str(b.description, 1000) || null);
		return json({ ok: true });
	} catch (e) {
		error(500, errMsg(e));
	}
}

export async function DELETE({ request }) {
	const b = await body(request);
	const list = str(b.list);
	if (!list.startsWith('todo.')) error(400, 'Lista no válida');
	try {
		rem.removeTodo(list, str(b.uid));
		return json({ ok: true });
	} catch (e) {
		error(500, errMsg(e));
	}
}
