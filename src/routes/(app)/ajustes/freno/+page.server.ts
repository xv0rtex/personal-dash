// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { config } from '#lib/server/config.ts';
import { listTokens } from '#lib/server/apitokens.ts';
import { frenoSettings, frenoStats, GRACES, preview } from '#lib/server/freno.ts';

export const load = () => ({
	settings: frenoSettings(),
	stats: frenoStats(),
	graces: [...GRACES],
	preview: preview(),
	hasToken: listTokens().some((t) => !t.revoked_at && t.scopes.includes('freno')),
	origin: config.origin
});
