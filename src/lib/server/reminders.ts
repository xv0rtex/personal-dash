// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Recordatorios: listas y elementos, en la base de datos del dashboard. Los avisos salen de notify.ts.
// Hasta diciembre de 2026 vivían en las listas To-do de Home Assistant: se traen una sola vez
// (reminders-import.ts) con los mismos identificadores, y desde entonces ya no se mira allí.
import { randomUUID } from 'node:crypto';
import { db, getSetting, setSetting } from './db';
import { listId, normDue } from './reminder-rules';

export type TodoItem = {
	uid: string;
	summary: string;
	status: 'needs_action' | 'completed';
	/** YYYY-MM-DD o YYYY-MM-DDTHH:MM, en hora local */
	due: string | null;
	description: string | null;
};
export type TodoList = { entityId: string; name: string; items: TodoItem[] };

const GONE = 'Ese recordatorio ya no existe';
const NO_LIST = 'Esa lista no existe';

const ITEM = "uid, summary, CASE WHEN done_at IS NULL THEN 'needs_action' ELSE 'completed' END AS status, due, description";

/** Todas las listas: lo pendiente en el orden en que se apuntó y lo hecho, lo último primero */
export function todoLists(): TodoList[] {
	const lists = db.prepare('SELECT id, name FROM reminder_lists ORDER BY position, created_at').all() as { id: string; name: string }[];
	const items = db.prepare(`SELECT list_id, ${ITEM} FROM reminders ORDER BY done_at DESC, id`).all() as (TodoItem & { list_id: string })[];
	const by = new Map<string, TodoItem[]>(lists.map((l) => [l.id, []]));
	for (const { list_id, ...i } of items) by.get(list_id)?.push(i);
	return lists.map((l) => ({ entityId: l.id, name: l.name, items: by.get(l.id)! }));
}

export function findTodo(list: string, uid: string): TodoItem | null {
	return (db.prepare(`SELECT ${ITEM} FROM reminders WHERE list_id = ? AND uid = ?`).get(list, uid) as TodoItem | undefined) ?? null;
}

const hasList = (id: string) => !!db.prepare('SELECT 1 FROM reminder_lists WHERE id = ?').get(id);

function dueOf(due: string | null | undefined): string | null {
	if (!due) return null;
	const d = normDue(due);
	if (!d) throw new Error('La fecha tiene que ser YYYY-MM-DD o YYYY-MM-DDTHH:MM');
	return d;
}

/** Añade un recordatorio y devuelve su uid. `uid` solo al deshacer un borrado, para que vuelva a ser el mismo. */
export function addTodo(list: string, summary: string, due?: string | null, description?: string | null, uid: string = randomUUID()): string {
	if (!hasList(list)) throw new Error(NO_LIST);
	db.prepare('INSERT INTO reminders (list_id, uid, summary, due, description, created_at) VALUES (?,?,?,?,?,?)').run(list, uid, summary, dueOf(due), description || null, Date.now());
	return uid;
}

function change(list: string, uid: string, set: string, value: unknown) {
	if (!db.prepare(`UPDATE reminders SET ${set} WHERE list_id = ? AND uid = ?`).run(value, list, uid).changes) throw new Error(GONE);
}

export const setTodoStatus = (list: string, uid: string, done: boolean) => change(list, uid, 'done_at = ?', done ? Date.now() : null);
export const renameTodo = (list: string, uid: string, summary: string) => change(list, uid, 'summary = ?', summary);
/** Cambia cuándo avisa (null: sin aviso) */
export const setTodoDue = (list: string, uid: string, due: string | null) => change(list, uid, 'due = ?', dueOf(due));
export const setTodoDescription = (list: string, uid: string, description: string | null) => change(list, uid, 'description = ?', description || null);

export function removeTodo(list: string, uid: string) {
	if (!db.prepare('DELETE FROM reminders WHERE list_id = ? AND uid = ?').run(list, uid).changes) throw new Error(GONE);
}

// ---- Listas -------------------------------------------------------------------------------------

/** Donde va lo que se apunta sin decir lista. Si aún no hay ninguna, se crea. */
export function defaultList(): string {
	const chosen = getSetting('reminders.default');
	if (chosen && hasList(chosen)) return chosen;
	const first = db.prepare('SELECT id FROM reminder_lists ORDER BY position, created_at LIMIT 1').get() as { id: string } | undefined;
	return first?.id ?? createList('Recordatorios');
}

export function setDefaultList(id: string) {
	if (!hasList(id)) throw new Error(NO_LIST);
	setSetting('reminders.default', id);
}

const ids = () => (db.prepare('SELECT id FROM reminder_lists').all() as { id: string }[]).map((l) => l.id);

function freeName(name: string, except = ''): string {
	const n = name.trim().slice(0, 60);
	if (!n) throw new Error('Ponle un nombre a la lista');
	const same = (db.prepare('SELECT name FROM reminder_lists WHERE id != ?').all(except) as { name: string }[]).some((l) => l.name.toLowerCase() === n.toLowerCase());
	if (same) throw new Error('Ya tienes una lista con ese nombre');
	return n;
}

export function createList(name: string): string {
	const n = freeName(name);
	const all = ids();
	const id = listId(n, all);
	db.prepare('INSERT INTO reminder_lists (id, name, position, created_at) VALUES (?,?,(SELECT COALESCE(MAX(position), 0) + 1 FROM reminder_lists),?)').run(id, n, Date.now());
	// Si solo avisan algunas listas, la nueva también: lo que apuntes en ella no se puede quedar callado
	const raw = getSetting('reminders.lists');
	if (raw) setSetting('reminders.lists', JSON.stringify([...(JSON.parse(raw) as string[]), id]));
	return id;
}

export function renameList(id: string, name: string) {
	if (!hasList(id)) throw new Error(NO_LIST);
	db.prepare('UPDATE reminder_lists SET name = ? WHERE id = ?').run(freeName(name, id), id);
}

/** Borra la lista con todo lo que tiene dentro */
export function deleteList(id: string) {
	if (!hasList(id)) throw new Error(NO_LIST);
	if (ids().length === 1) throw new Error('Es tu única lista: crea otra antes de borrarla');
	db.prepare('DELETE FROM reminder_lists WHERE id = ?').run(id);
}
