// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error } from '@sveltejs/kit';
import * as files from '#lib/server/files.ts';

export async function load({ params, url }) {
	if (!files.filesEnabled()) return { missing: files.root(), dir: null, entries: [], file: null, text: null };
	const path = params.path ?? '';
	try {
		const e = files.info(path);
		if (e.kind === 'dir') {
			const { dir, entries } = files.list(path, { hidden: url.searchParams.get('ocultos') === '1' });
			return { missing: null, dir, entries, file: null, text: null };
		}
		const text = files.editable(e.kind) && e.size <= files.MAX_TEXT ? files.readText(path).text : null;
		return { missing: null, dir: null, entries: [], file: e, text };
	} catch (e) {
		if (e instanceof files.FileError) error(e.status, e.message);
		throw e;
	}
}
