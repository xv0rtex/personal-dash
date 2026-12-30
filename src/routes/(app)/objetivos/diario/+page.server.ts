// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { listCredentials } from '#lib/server/auth.ts';
import { encryptionReady } from '#lib/server/secret.ts';
import { config } from '#lib/server/config.ts';

/** Aquí no va nada del diario: se pide aparte, ya abierto con la passkey */
export function load() {
	return {
		demo: config.demo,
		ready: encryptionReady(),
		passkey: config.demo || listCredentials().some((c) => c.kind === 'passkey')
	};
}
