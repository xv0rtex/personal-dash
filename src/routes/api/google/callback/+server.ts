// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error, redirect } from '@sveltejs/kit';
import { exchangeCode } from '#lib/server/integrations/google.ts';
import { errMsg } from '#lib/server/http.ts';

export async function GET({ url, cookies }) {
	const state = cookies.get('google_state');
	cookies.delete('google_state', { path: '/api/google' });
	if (!state || state !== url.searchParams.get('state')) error(400, 'Estado OAuth no válido');
	const code = url.searchParams.get('code');
	if (!code) error(400, url.searchParams.get('error') ?? 'Sin código');
	try {
		await exchangeCode(code);
	} catch (e) {
		error(500, errMsg(e));
	}
	redirect(303, '/ajustes/integraciones?google=ok');
}
