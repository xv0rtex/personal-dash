// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { json } from '@sveltejs/kit';
import { setSetting } from '#lib/server/db.ts';
import { body } from '#lib/server/http.ts';
import { setUiLang } from '#lib/server/lang.ts';

export async function PUT({ request }) {
	const b = await body<{ theme?: string; accent?: string; lang?: string }>(request);
	if (b.lang) setUiLang(b.lang);
	if (b.theme && ['system', 'light', 'dark'].includes(b.theme)) setSetting('ui.theme', b.theme);
	if (b.accent && /^#[0-9a-fA-F]{6}$/.test(b.accent)) setSetting('ui.accent', b.accent);
	return json({ ok: true });
}
