// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { json } from '@sveltejs/kit';
import { syncStatus } from '#lib/server/sync.ts';

/** Cómo va la sincronización con tu Mac */
export async function GET() {
	return json(await syncStatus());
}
