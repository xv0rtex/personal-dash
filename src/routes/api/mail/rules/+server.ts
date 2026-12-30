// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error, json } from '@sveltejs/kit';
import { addRule, listRules } from '#lib/server/mail-labels.ts';
import { applyRules } from '#lib/server/mail-classify.ts';
import { invalidate } from '#lib/server/cache.ts';
import { body, errMsg } from '#lib/server/http.ts';

export function GET() {
	return json({ rules: listRules() });
}

// «Siempre importante» / «nunca importante» para un remitente (ana@uni.example) o un dominio (@uni.example)
export async function POST({ request }) {
	const b = await body<{ pattern?: string; important?: boolean }>(request);
	try {
		const rule = addRule(String(b.pattern ?? ''), b.important !== false);
		// Que valga también para lo que ya tienes en la bandeja
		const applied = await applyRules().catch(() => 0);
		invalidate('mail:list:');
		return json({ rule, applied });
	} catch (e) {
		error(400, errMsg(e));
	}
}
