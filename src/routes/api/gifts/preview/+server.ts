// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Regalos: título, foto y precio de un enlace de tienda (para rellenar el formulario solo)
import { error, json } from '@sveltejs/kit';
import { feature } from '#lib/server/features.ts';
import { linkPreview } from '#lib/server/gifts.ts';

export async function GET({ url }) {
	if (!feature('regalos')) error(404);
	try {
		return json(await linkPreview(url.searchParams.get('url') ?? ''));
	} catch (e) {
		return json({ title: null, image: null, price: null, site: '', error: e instanceof Error ? e.message : String(e) });
	}
}
