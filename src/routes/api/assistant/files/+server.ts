// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error, json } from '@sveltejs/kit';
import { MAX_CHAT_FILE, saveChatFile } from '#lib/server/chatfiles.ts';

/** Subir un archivo al chat limpio: el cuerpo es el archivo (octet-stream); el nombre va en X-Filename (codificado) y el tipo en X-Filetype */
export async function POST({ request }) {
	const raw = request.headers.get('x-filename') ?? '';
	let name = 'archivo';
	try {
		name = decodeURIComponent(raw) || 'archivo';
	} catch {
		/* nombre raro: se queda «archivo» */
	}
	const size = Number(request.headers.get('content-length') ?? 0);
	if (size > MAX_CHAT_FILE) error(413, `Pasa de ${MAX_CHAT_FILE / 1024 / 1024} MB`);
	let data: Buffer;
	try {
		data = Buffer.from(await request.arrayBuffer());
	} catch {
		error(413, `Pasa de ${MAX_CHAT_FILE / 1024 / 1024} MB`);
	}
	if (!data.length) error(400, 'El archivo está vacío');
	try {
		return json(saveChatFile(name, data, 'user', request.headers.get('x-filetype') || undefined));
	} catch (e) {
		error(400, e instanceof Error ? e.message : String(e));
	}
}
