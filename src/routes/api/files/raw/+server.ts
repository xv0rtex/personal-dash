// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error } from '@sveltejs/kit';
import { createReadStream } from 'node:fs';
import { Readable } from 'node:stream';
import * as files from '#lib/server/files.ts';
import { errMsg } from '#lib/server/http.ts';

/**
 * El archivo tal cual: ?path=…[&download=1][&v=mtime]
 * Con Range (para avanzar en vídeos y audios). Lo que no es PDF va con CSP «sandbox»: un HTML
 * o un SVG de la carpeta se ve, pero no ejecuta nada con tu sesión.
 */
export async function GET({ url, request }) {
	let f: ReturnType<typeof files.forStream>;
	try {
		f = files.forStream(url.searchParams.get('path') ?? '');
	} catch (e) {
		if (e instanceof files.FileError) error(e.status, e.message);
		error(500, errMsg(e));
	}
	const { entry } = f;
	const etag = `"${entry.size.toString(36)}-${entry.mtime.toString(36)}"`;
	// El JavaScript de la carpeta se sirve como texto: así no se puede cargar como <script> desde
	// esta web (con nosniff, el navegador no lo ejecuta). Auditoría B5.
	const scriptLike = /javascript|ecmascript|^text\/jsx?$/i.test(entry.mime) || /\.(m?js|cjs|jsx)$/i.test(entry.name);
	const headers = new Headers({
		'content-type': scriptLike ? 'text/plain; charset=utf-8' : entry.mime,
		'cross-origin-resource-policy': 'same-origin',
		'accept-ranges': 'bytes',
		'last-modified': new Date(entry.mtime).toUTCString(),
		etag,
		// Con ?v= (la fecha de modificación) la URL cambia cuando cambia el archivo
		'cache-control': url.searchParams.has('v') ? 'private, max-age=31536000, immutable' : 'private, no-cache',
		'x-content-type-options': 'nosniff'
	});
	const download = url.searchParams.get('download') === '1';
	const ascii = entry.name.replace(/[^\x20-\x7e]|["\\]/g, '_');
	headers.set('content-disposition', `${download ? 'attachment' : 'inline'}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(entry.name)}`);
	if (entry.kind !== 'pdf') headers.set('content-security-policy', "default-src 'none'; img-src 'self' data:; media-src 'self'; style-src 'unsafe-inline'; sandbox");

	if (request.headers.get('if-none-match') === etag) return new Response(null, { status: 304, headers });

	const range = request.headers.get('range')?.match(/^bytes=(\d*)-(\d*)$/);
	let start = 0;
	let end = entry.size - 1;
	let status = 200;
	if (range && entry.size > 0) {
		if (range[1] === '') {
			start = Math.max(0, entry.size - Number(range[2]));
		} else {
			start = Number(range[1]);
			if (range[2] !== '') end = Math.min(Number(range[2]), entry.size - 1);
		}
		if (start > end || start >= entry.size) {
			headers.set('content-range', `bytes */${entry.size}`);
			return new Response(null, { status: 416, headers });
		}
		status = 206;
		headers.set('content-range', `bytes ${start}-${end}/${entry.size}`);
	}
	headers.set('content-length', String(entry.size === 0 ? 0 : end - start + 1));
	if (entry.size === 0) return new Response(null, { status: 200, headers });
	const stream = Readable.toWeb(createReadStream(f.abs, { start, end })) as ReadableStream;
	return new Response(stream, { status, headers });
}
