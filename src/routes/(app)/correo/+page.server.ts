// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { listAccounts } from '#lib/server/mail.ts';
import { encryptionReady } from '#lib/server/secret.ts';

// Los correos se piden desde el navegador (IMAP puede tardar): aquí solo las cuentas
export function load() {
	return { accounts: listAccounts(), encryption: encryptionReady() };
}
