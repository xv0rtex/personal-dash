// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { syncStatus } from '#lib/server/sync.ts';
import { macTokenInfo } from '#lib/server/mcp.ts';

export async function load() {
	return { status: await syncStatus(), mcp: macTokenInfo() };
}
