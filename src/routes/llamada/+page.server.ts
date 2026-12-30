// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { redirect } from '@sveltejs/kit';
import { feature } from '#lib/server/features.ts';
import { integrations } from '#lib/server/config.ts';

export function load({ url }) {
	if (!feature('llamadas')) redirect(303, '/ajustes/funciones?apagada=llamadas');
	return { configured: integrations.call(), plan: url.searchParams.get('plan') === '1' };
}
