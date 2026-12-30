// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { redirect } from '@sveltejs/kit';
import { microsoftAuthUrl } from '#lib/server/mail-oauth.ts';
import { encryptionReady } from '#lib/server/secret.ts';
import { config } from '#lib/server/config.ts';

// «Conectar con Microsoft»: a su página de inicio de sesión (con PKCE y un state de un solo uso)
export function GET() {
	if (!encryptionReady()) redirect(303, `/ajustes/correo?ms=${encodeURIComponent('Falta ENCRYPTION_KEY en el .env')}`);
	let url: string;
	try {
		url = microsoftAuthUrl();
	} catch (e) {
		redirect(303, `/ajustes/correo?ms=${encodeURIComponent(e instanceof Error ? e.message : String(e))}`);
	}
	// Solo se sale hacia el inicio de sesión de Microsoft
	redirect(303, url, { external: [new URL(config.msAuthority).origin] });
}
