// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error, json } from '@sveltejs/kit';
import { reorder } from '#lib/server/habits.ts';
import { body } from '#lib/server/http.ts';

export async function POST({ request }) {
	const { ids } = await body<{ ids: number[] }>(request);
	if (!Array.isArray(ids) || !ids.every(Number.isInteger)) error(400, 'ids no válidos');
	reorder(ids);
	return json({ ok: true });
}
