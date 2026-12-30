// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { COLORS, listAccounts, PRESETS } from '#lib/server/mail.ts';
import { listRules } from '#lib/server/mail-labels.ts';
import { DEFAULT_HINT, senderSuggestions } from '#lib/server/mail-classify.ts';
import { microsoftEnabled, microsoftRedirect } from '#lib/server/mail-oauth.ts';
import { encryptionReady } from '#lib/server/secret.ts';
import { getSetting } from '#lib/server/db.ts';
import { config, integrations } from '#lib/server/config.ts';

export async function load({ url }) {
	// Remitentes frecuentes sin regla (si el correo tarda, la página no espera)
	const suggestions = await Promise.race([senderSuggestions().catch(() => []), new Promise<[]>((r) => setTimeout(() => r([]), 2500))]);
	return {
		suggestions,
		accounts: listAccounts(),
		encryption: encryptionReady(),
		colors: COLORS,
		bridge: `${PRESETS.proton.host}:${PRESETS.proton.port}`,
		microsoft: { enabled: microsoftEnabled(), redirect: microsoftRedirect() },
		// Resultado de «Conectar con Microsoft» (ok o el error explicado)
		ms: url.searchParams.get('ms'),
		rules: listRules(),
		classify: {
			claude: integrations.claude(),
			ai: getSetting('mail.ai', '1') === '1',
			notify: getSetting('mail.notify', '1') === '1',
			hint: getSetting('mail.hint', ''),
			defaultHint: DEFAULT_HINT,
			model: config.mailModel
		}
	};
}
