// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { loadDashboard } from '#lib/server/dashboard.ts';
import { config } from '#lib/server/config.ts';
import { hasSubs, publicKey } from '#lib/server/push.ts';
import { openNudge } from '#lib/server/tars.ts';
import { cachedSummary } from '#lib/server/summary.ts';

export async function load() {
	return { dash: await loadDashboard(), summary: cachedSummary(), nudge: openNudge(), push: config.demo ? null : { publicKey: publicKey(), any: hasSubs() } };
}
