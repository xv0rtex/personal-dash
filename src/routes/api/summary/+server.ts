// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error, json } from '@sveltejs/kit';
import { getSummary } from '#lib/server/summary.ts';
import { integrations } from '#lib/server/config.ts';
import { errMsg } from '#lib/server/http.ts';

// GET: el del día (lo genera si no existe). POST: regenerar.
export async function GET() {
	if (!integrations.claude()) error(503, 'IA no configurada: falta CLAUDE_CODE_OAUTH_TOKEN en el .env');
	try {
		return json(await getSummary(false));
	} catch (e) {
		console.error('[claude]', e);
		error(500, errMsg(e));
	}
}

export async function POST() {
	if (!integrations.claude()) error(503, 'IA no configurada: falta CLAUDE_CODE_OAUTH_TOKEN en el .env');
	try {
		return json(await getSummary(true));
	} catch (e) {
		console.error('[claude]', e);
		error(500, errMsg(e));
	}
}
