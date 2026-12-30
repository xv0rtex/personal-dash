// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { json } from '@sveltejs/kit';
import { searchFast, searchSlow } from '#lib/server/search.ts';

// ?q=texto → lo local al momento; con &slow=1, lo que hay que pedir fuera (calendario, correo…)
export async function GET({ url }) {
	const q = (url.searchParams.get('q') ?? '').slice(0, 120);
	return json({ q, groups: url.searchParams.get('slow') ? await searchSlow(q) : searchFast(q) });
}
