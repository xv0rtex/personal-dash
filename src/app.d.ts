// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
declare global {
	namespace App {
		interface Locals {
			session: { id: string } | null;
			/** Petición a /api/v1 con un token de app (en vez de sesión) */
			apiToken?: { id: number; name: string; scopes: string[] };
		}
	}
}

export {};
