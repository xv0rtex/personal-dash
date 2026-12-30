// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Freno al scroll: lo llama el atajo del iPhone (permiso «Freno al scroll», scope freno).
//   POST { app: "instagram" }                               → { ok, preguntar? }: sin `preguntar`, no hay que hacer nada
//   POST { app: "instagram", respuesta: "sigo" | "dejo" }   → apunta lo que has elegido
import { ApiError, readBody, text, v1 } from '#lib/server/api-v1.ts';
import { answered, opened } from '#lib/server/freno.ts';
import { APPS, isApp } from '#lib/server/freno-rules.ts';

export const POST = v1('freno', async ({ request }) => {
	const b = await readBody(request);
	const app = text(b.app, 30).toLowerCase();
	if (!isApp(app)) throw new ApiError(400, `app: usa ${Object.keys(APPS).join(', ')}`);
	const r = text(b.respuesta, 10).toLowerCase();
	if (!r) return opened(app);
	if (r !== 'sigo' && r !== 'dejo') throw new ApiError(400, 'respuesta: usa "sigo" o "dejo"');
	return answered(app, r);
});
