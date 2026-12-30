// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { config } from '#lib/server/config.ts';

export const load = () => ({ email: config.contactEmail });
