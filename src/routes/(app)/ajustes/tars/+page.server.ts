// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { canNotify } from '#lib/server/notify.ts';
import { mutes, nudgeLog, tarsSettings, thoughtToday } from '#lib/server/tars.ts';

export function load() {
	return { settings: tarsSettings(), thought: thoughtToday(), mutes: mutes(), log: nudgeLog(), canNotify: canNotify() };
}
