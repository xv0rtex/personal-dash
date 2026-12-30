// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Cerebro: búsqueda en lo legible del vault (wiki/, output/ y el inbox del mes; nunca lo privado)
import { error, json } from '@sveltejs/kit';
import { cerebroActive } from '#lib/server/cerebro.ts';
import { search } from '#lib/server/cerebro-lector.ts';

export function GET({ url }) {
	if (!cerebroActive()) error(404, 'El cerebro no está disponible');
	const q = (url.searchParams.get('q') ?? '').trim().slice(0, 200);
	return json({ hits: q ? search(q, 60) : [] });
}
