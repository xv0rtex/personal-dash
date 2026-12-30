// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { integrations } from '#lib/server/config.ts';
import { listReviews, weeklySettings } from '#lib/server/weekly.ts';

export const load = () => ({ reviews: listReviews(), settings: weeklySettings(), claude: integrations.claude() });
