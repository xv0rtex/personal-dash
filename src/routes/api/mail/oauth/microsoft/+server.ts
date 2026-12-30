// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { redirect } from '@sveltejs/kit';
import { microsoftError, microsoftExchange } from '#lib/server/mail-oauth.ts';
import { saveOutlookAccount } from '#lib/server/mail.ts';

// Vuelta de Microsoft: cambia el código por los tokens, comprueba que entra por IMAP y guarda la cuenta
function back(msg: string): never {
	redirect(303, `/ajustes/correo?ms=${encodeURIComponent(msg)}`);
}

export async function GET({ url }) {
	const err = url.searchParams.get('error');
	if (err) back(microsoftError(err, url.searchParams.get('error_description') ?? ''));
	const code = url.searchParams.get('code');
	const state = url.searchParams.get('state');
	if (!code || !state) back('Microsoft no ha devuelto el código.');
	let msg = 'ok';
	try {
		const t = await microsoftExchange(code!, state!);
		await saveOutlookAccount(t.email, t.refresh, t.access);
		import('#lib/server/mail-classify.ts').then((m) => m.classifyNew()).catch(() => {});
	} catch (e) {
		msg = e instanceof Error ? e.message : String(e);
	}
	back(msg);
}
