// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error, json } from '@sveltejs/kit';
import * as files from '#lib/server/files.ts';
import { body, errMsg } from '#lib/server/http.ts';

function fail(e: unknown): never {
	if (e instanceof files.FileError) error(e.status, e.message);
	error(500, errMsg(e));
}

/**
 * ?path=…            carpeta (lista) o archivo (info y, si es texto, su contenido)
 * ?q=…&path=…        buscar por nombre bajo esa carpeta
 * ?trash=1           la papelera
 * ?meta=1            solo la info (sin el contenido)
 */
export async function GET({ url }) {
	try {
		if (url.searchParams.has('trash')) return json({ items: files.trashList() });
		const path = url.searchParams.get('path') ?? '';
		const q = url.searchParams.get('q');
		if (q) return json({ results: files.search(q, path, 200) });
		const e = files.info(path);
		// Solo la fecha y el tamaño (el editor mira cada poco si ha cambiado en el Mac)
		if (url.searchParams.has('meta')) return json({ entry: e });
		if (e.kind === 'dir') return json(files.list(path, { hidden: url.searchParams.get('hidden') === '1' }));
		if (files.editable(e.kind) && e.size <= files.MAX_TEXT) return json({ entry: e, text: files.readText(path).text });
		return json({ entry: e });
	} catch (e) {
		fail(e);
	}
}

/**
 * { op: 'write', path, text, baseMtime? , create? }  guardar texto (409 si ha cambiado)
 * { op: 'mkdir', path }
 * { op: 'move', from, to }                            renombrar o mover
 * { op: 'trash', paths: [] }                          a la papelera
 * { op: 'restore', id } · { op: 'purge', id? }        papelera
 */
export async function POST({ request }) {
	const b = await body(request);
	try {
		switch (b.op) {
			case 'write':
				return json({
					entry: files.writeText(b.path, typeof b.text === 'string' ? b.text : '', {
						baseMtime: typeof b.baseMtime === 'number' ? b.baseMtime : null,
						mode: b.create ? 'create' : 'replace'
					})
				});
			case 'mkdir':
				return json({ entry: files.makeDir(b.path) });
			case 'move':
				return json({ entry: files.move(b.from, b.to) });
			case 'trash': {
				const list = Array.isArray(b.paths) ? b.paths.slice(0, 500) : [b.path];
				return json({ items: list.map((p) => files.trash(p)) });
			}
			case 'restore':
				return json({ entry: files.restore(String(b.id ?? '')) });
			case 'purge':
				files.emptyTrash(typeof b.id === 'string' ? b.id : undefined);
				return json({ ok: true });
			default:
				error(400, 'Operación desconocida');
		}
	} catch (e) {
		if (e && typeof e === 'object' && 'status' in e && 'body' in e) throw e;
		fail(e);
	}
}
