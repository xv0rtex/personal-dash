// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Mandar a tu Telegram archivos de una idea: { files?: string[], all?: boolean }
import { error, json } from '@sveltejs/kit';
import { body, errMsg } from '#lib/server/http.ts';
import { getIdea, sendIdeaFiles } from '#lib/server/taller.ts';

export async function POST({ params, request }) {
	const id = Number(params.id);
	if (!Number.isInteger(id) || !getIdea(id)) error(404, 'Esa idea no existe');
	const b = await body(request);
	try {
		return json({ message: await sendIdeaFiles(id, { files: b.files, all: b.all }) });
	} catch (e) {
		error(400, errMsg(e));
	}
}
