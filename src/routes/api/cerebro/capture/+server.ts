// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Cerebro: captura rápida (una línea al inbox del dashboard del mes)
import { error, json } from '@sveltejs/kit';
import { body } from '#lib/server/http.ts';
import { appendInbox, cerebroActive } from '#lib/server/cerebro.ts';

export async function POST({ request }) {
	if (!cerebroActive()) error(404, 'El cerebro no está disponible');
	const b = await body<{ text?: string }>(request);
	try {
		return json(appendInbox('dashboard', String(b.text ?? '')));
	} catch (e) {
		error(400, e instanceof Error ? e.message : String(e));
	}
}
