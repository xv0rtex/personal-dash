// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error, json } from '@sveltejs/kit';
import { errMsg } from '#lib/server/http.ts';
import { findPages } from '#lib/server/integrations/books.ts';

/** ?t=título&a=autor&p=portada: las páginas del libro, o null si no se saben */
export async function GET({ url }) {
	const q = (k: string) => url.searchParams.get(k) ?? '';
	try {
		return json({ pages: await findPages(q('t'), q('a'), q('p')) });
	} catch (e) {
		error(502, errMsg(e));
	}
}
