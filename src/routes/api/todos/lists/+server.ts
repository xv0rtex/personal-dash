// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error, json } from '@sveltejs/kit';
import { createList, deleteList, renameList, setDefaultList } from '#lib/server/reminders.ts';
import { skipImport } from '#lib/server/reminders-import.ts';
import { body, errMsg, str } from '#lib/server/http.ts';

const run = (fn: () => unknown) => {
	try {
		return json({ ok: true, id: fn() ?? undefined });
	} catch (e) {
		error(400, errMsg(e));
	}
};

// Lista nueva
export async function POST({ request }) {
	const b = await body(request);
	return run(() => createList(str(b.name, 60)));
}

// Cambiar el nombre, ponerla por defecto o dejar de buscar lo que falta en Home Assistant
export async function PATCH({ request }) {
	const b = await body(request);
	return run(() => {
		if (b.skipImport === true) return skipImport();
		if (typeof b.name === 'string') renameList(str(b.id), str(b.name, 60));
		if (b.default === true) setDefaultList(str(b.id));
	});
}

// Borrar la lista con lo que tiene dentro
export async function DELETE({ request }) {
	const b = await body(request);
	return run(() => deleteList(str(b.id)));
}
