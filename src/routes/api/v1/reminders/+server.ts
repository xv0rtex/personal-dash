// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Recordatorios.
//   GET    → { lists, items } pendientes, por fecha
//   POST   { summary, due?, list?, description? } → crea uno
//   PATCH  { list, uid, done?, snooze?: "1h"|"tomorrow"|fecha, due?, summary? }
import * as rem from '#lib/server/reminders.ts';
import { ApiError, openReminders, readBody, snoozeTo, text, v1 } from '#lib/server/api-v1.ts';

const parseDue = (v: unknown): string | null => {
	if (v === null || v === undefined || v === '') return null;
	if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/.test(v)) return v;
	throw new ApiError(400, 'due: usa YYYY-MM-DD o YYYY-MM-DDTHH:MM (hora de Madrid)');
};

function ownList(list: string) {
	const { lists } = openReminders();
	if (!lists.some((l) => l.id === list)) throw new ApiError(404, 'Esa lista no existe');
}

export const GET = v1('reminders', () => openReminders());

export const POST = v1('reminders', async ({ request }) => {
	const b = await readBody(request);
	const summary = text(b.summary, 200);
	if (!summary) throw new ApiError(400, 'Falta summary');
	const list = text(b.list, 120) || rem.defaultList();
	if (b.list) ownList(list);
	const uid = rem.addTodo(list, summary, parseDue(b.due), text(b.description, 1000) || undefined);
	return { ok: true, list, uid };
});

export const PATCH = v1('reminders', async ({ request }) => {
	const b = await readBody(request);
	const list = text(b.list, 120);
	const uid = text(b.uid, 200);
	if (!list || !uid) throw new ApiError(400, 'Faltan list y uid');
	ownList(list);
	const item = rem.findTodo(list, uid);
	if (!item) throw new ApiError(404, 'Ese recordatorio ya no existe');
	if (typeof b.done === 'boolean') rem.setTodoStatus(list, uid, b.done);
	if (typeof b.snooze === 'string') rem.setTodoDue(list, uid, snoozeTo(b.snooze));
	else if ('due' in b) rem.setTodoDue(list, uid, parseDue(b.due));
	if (text(b.summary, 200)) rem.renameTodo(list, uid, text(b.summary, 200));
	return { ok: true, item: rem.findTodo(list, uid) };
});
