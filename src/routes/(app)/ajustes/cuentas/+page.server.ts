// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { listCountdowns } from '#lib/server/countdowns.ts';

export function load() {
	return { items: listCountdowns(true) };
}
