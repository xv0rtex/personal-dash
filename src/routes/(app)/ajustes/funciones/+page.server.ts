// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { featureStates } from '#lib/server/features.ts';

export async function load() {
	return { states: await featureStates() };
}
