// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { json } from '@sveltejs/kit';
import { setSetting } from '#lib/server/db.ts';
import { body } from '#lib/server/http.ts';

// Clasificación del correo: con Claude o solo reglas, avisos de lo importante y qué es importante para ti
export async function PUT({ request }) {
	const b = await body<{ ai?: boolean; notify?: boolean; hint?: string }>(request);
	if (typeof b.ai === 'boolean') setSetting('mail.ai', b.ai ? '1' : '0');
	if (typeof b.notify === 'boolean') setSetting('mail.notify', b.notify ? '1' : '0');
	if (typeof b.hint === 'string') setSetting('mail.hint', b.hint.trim().slice(0, 1500));
	return json({ ok: true });
}

/** Volver a clasificar con la IA lo de las dos últimas semanas (lo que marcaste tú o tus reglas no se toca) */
export async function POST() {
	const { forgetAiLabels } = await import('#lib/server/mail-labels.ts');
	const n = forgetAiLabels(14);
	const { classifyNew } = await import('#lib/server/mail-classify.ts');
	classifyNew().catch((e) => console.error('[correo]', e));
	return json({ ok: true, forgotten: n });
}
