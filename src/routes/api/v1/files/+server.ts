// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Archivos para apps propias (token con permiso «Archivos»): la carpeta Dash por rutas.
//   GET  /api/v1/files?path=Notas            lista una carpeta
//   GET  /api/v1/files?path=Notas/x.md       info del archivo (y su texto si es de texto)
//   GET  /api/v1/files?q=factura             buscar por nombre
//   GET  /api/v1/files/raw?path=…            el archivo tal cual
//   PUT  /api/v1/files { path, text, mode?: replace|append|create, base_mtime? }
//   POST /api/v1/files?dir=Notas&name=x.pdf  sube un archivo (el cuerpo son los bytes, hasta 20 MB)
import { ApiError, readBody, v1 } from '#lib/server/api-v1.ts';
import * as files from '#lib/server/files.ts';

const wrap = <T>(fn: () => T): T => {
	try {
		return fn();
	} catch (e) {
		if (e instanceof files.FileError) throw new ApiError(e.status, e.message);
		throw e;
	}
};

export const GET = v1('files', ({ url }) =>
	wrap(() => {
		const path = url.searchParams.get('path') ?? '';
		const q = url.searchParams.get('q');
		if (q) return { results: files.search(q, path, 200) };
		const e = files.info(path);
		if (e.kind === 'dir') return files.list(path);
		return { entry: e, ...(files.editable(e.kind) && e.size <= files.MAX_TEXT ? { text: files.readText(path).text } : {}) };
	})
);

export const PUT = v1('files', async ({ request }) => {
	const b = await readBody(request);
	if (typeof b.text !== 'string') throw new ApiError(400, 'Falta text');
	const mode = b.mode === 'append' || b.mode === 'create' ? b.mode : 'replace';
	return wrap(() => ({ entry: files.writeText(b.path, b.text as string, { mode, baseMtime: typeof b.base_mtime === 'number' ? b.base_mtime : null }) }));
});

export const POST = v1('files', async ({ request, url }) => {
	const data = Buffer.from(await request.arrayBuffer());
	return wrap(() => ({ entry: files.saveBytes(url.searchParams.get('dir') ?? '', url.searchParams.get('name') ?? '', data) }));
});
