// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { config, integrations } from '#lib/server/config.ts';
import { getSetting } from '#lib/server/db.ts';
import { uiLang } from '#lib/server/lang.ts';
import { featureStates } from '#lib/server/features.ts';

export async function load() {
	return {
		states: await featureStates(),
		name: config.userName,
		claude: integrations.claude(),
		done: getSetting('setup.done', '') === '1',
		lang: uiLang()
	};
}
