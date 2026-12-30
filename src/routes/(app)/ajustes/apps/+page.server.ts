// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { config } from '#lib/server/config.ts';
import { listTokens, SCOPE_LABEL, SCOPES } from '#lib/server/apitokens.ts';

export function load() {
	return { tokens: listTokens(), scopes: SCOPES.map((s) => ({ id: s, label: SCOPE_LABEL[s] })), origin: config.origin };
}
