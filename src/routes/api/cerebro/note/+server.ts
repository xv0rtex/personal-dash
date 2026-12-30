// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Cerebro: una nota (por ruta o por nombre de [[vínculo]]) con su frontmatter y quién la enlaza.
// Lo privado responde igual que lo que no existe (cerebro-lector).
import { error, json } from '@sveltejs/kit';
import { cerebroActive } from '#lib/server/cerebro.ts';
import { backlinks, readNote } from '#lib/server/cerebro-lector.ts';

export function GET({ url }) {
	if (!cerebroActive()) error(404, 'El cerebro no está disponible');
	const ref = (url.searchParams.get('path') ?? '').trim() || (url.searchParams.get('name') ?? '').trim();
	if (!ref) error(404, 'No encuentro esa nota en el cerebro.');
	try {
		const n = readNote(ref, 400_000);
		return json({ path: n.path, fm: n.fm, body: n.body, mtime: n.mtime, size: n.size, backlinks: backlinks(n.path) });
	} catch {
		error(404, 'No encuentro esa nota en el cerebro.');
	}
}
