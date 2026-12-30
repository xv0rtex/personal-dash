// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { credentialCount, keyCount } from '#lib/server/auth.ts';
import { config } from '#lib/server/config.ts';
import { passwordLoginEnabled } from '#lib/server/password.ts';

export function load({ url, locals }) {
	const firstRun = credentialCount() === 0;
	return {
		firstRun,
		setup: firstRun || url.searchParams.has('setup'),
		loggedIn: !!locals.session,
		host: url.host,
		// Sin sesión no se dice de quién es
		name: config.demo ? config.userName : '',
		passwordLogin: passwordLoginEnabled(),
		// Hay alguna llave U2F registrada (el Flipper): botón para entrar con ella
		hasKeys: keyCount() > 0
	};
}
