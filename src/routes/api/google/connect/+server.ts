// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error, redirect } from '@sveltejs/kit';
import { authUrl } from '#lib/server/integrations/google.ts';
import { integrations, config } from '#lib/server/config.ts';

export function GET({ cookies }) {
	if (!integrations.google()) error(503, 'Faltan GOOGLE_CLIENT_ID y GOOGLE_CLIENT_SECRET');
	const { url, state } = authUrl();
	cookies.set('google_state', state, {
		path: '/api/google',
		httpOnly: true,
		sameSite: 'lax',
		secure: config.origin.startsWith('https://'),
		maxAge: 600
	});
	// SvelteKit 3 exige permitir explícitamente las redirecciones a otro dominio
	redirect(303, url, { external: ['https://accounts.google.com'] });
}
