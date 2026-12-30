// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error, json } from '@sveltejs/kit';
import { CHAT_ID, deleteChat, getChat, saveChat, type StoredMessage } from '#lib/server/chats.ts';
import { body, errMsg } from '#lib/server/http.ts';

export function GET({ params }) {
	if (!CHAT_ID.test(params.id)) error(400, 'id no válido');
	const c = getChat(params.id);
	if (!c) error(404, 'Esa conversación ya no está');
	return json(c);
}

/** Guardar la conversación entera (la web lo hace tras cada respuesta) */
export async function PUT({ params, request }) {
	const b = await body<{ mode?: unknown; messages?: unknown }>(request);
	if (!Array.isArray(b.messages)) error(400, 'Faltan los mensajes');
	try {
		saveChat(params.id, b.mode === 'plain' ? 'plain' : 'dash', b.messages as StoredMessage[]);
		return json({ ok: true });
	} catch (e) {
		error(400, errMsg(e));
	}
}

export async function DELETE({ params }) {
	if (!CHAT_ID.test(params.id)) error(400, 'id no válido');
	deleteChat(params.id);
	return json({ ok: true });
}
