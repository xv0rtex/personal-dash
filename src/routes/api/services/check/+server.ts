// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// «Comprobar ahora»: una ronda (de todos o de uno) sin esperar al minuto.
import { json } from '@sveltejs/kit';
import { body } from '#lib/server/http.ts';
import { listServices, runServiceChecks } from '#lib/server/services.ts';

export async function POST({ request }) {
	const b = await body(request).catch(() => ({}) as Record<string, unknown>);
	await runServiceChecks({ force: true, id: b.id ? Number(b.id) : undefined });
	return json(listServices());
}
