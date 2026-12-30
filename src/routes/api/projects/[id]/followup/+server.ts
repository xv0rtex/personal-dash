// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error, json } from '@sveltejs/kit';
import { body, errMsg } from '#lib/server/http.ts';
import { clearFollowup, saveFollowup } from '#lib/server/followups.ts';

// Apuntar a mano lo que vas a hacer con un pendiente («a finales de noviembre»)
export async function PUT({ params, request }) {
	const b = await body<{ said?: string; until?: string | null }>(request);
	try {
		const r = await saveFollowup(Number(params.id), { said: String(b.said ?? ''), until: b.until ?? null });
		return json({ ok: true, project: r.project });
	} catch (e) {
		error(400, errMsg(e));
	}
}

// Olvidar lo que dijiste: vuelve a recordártelo cuando toque
export function DELETE({ params }) {
	clearFollowup(Number(params.id));
	return json({ ok: true });
}
