// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { listFeeds } from '#lib/server/integrations/news.ts';

export function load() {
	return { feeds: listFeeds() };
}
