// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { config, integrations } from '#lib/server/config.ts';
import { getSetting } from '#lib/server/db.ts';
import { activeChannels, availableChannels, quietHours, reminderHour, watchedLists } from '#lib/server/notify.ts';
import { defaultList, todoLists } from '#lib/server/reminders.ts';
import { importPending } from '#lib/server/reminders-import.ts';
import { alexaInstalled, speakerDevices, speakerSettings } from '#lib/server/speaker.ts';
import { listSubs, publicKey } from '#lib/server/push.ts';
import { liveStatus } from '#lib/server/live.ts';

export async function load() {
	const lists = todoLists();
	const [alexa, devices] = integrations.ha() ? await Promise.all([alexaInstalled(), speakerDevices().catch(() => [])]) : [false, []];
	return {
		telegram: { token: integrations.telegram(), chat: !!config.telegramChatId },
		ha: { configured: integrations.ha(), service: config.haNotifyService },
		available: availableChannels(),
		active: activeChannels(),
		hour: reminderHour(),
		enabled: getSetting('reminders.enabled', '1') === '1',
		lists: lists.map((l) => ({
			id: l.entityId,
			name: l.name,
			withDue: l.items.filter((i) => i.status === 'needs_action' && i.due).length,
			total: l.items.length
		})),
		defaultList: lists.length ? defaultList() : null,
		importing: importPending(),
		watched: watchedLists(),
		speaker: { ...speakerSettings(), alexa, devices },
		live: await liveStatus(),
		quiet: quietHours(),
		push: { publicKey: publicKey(), devices: listSubs().map(({ id, label, created_at, last_ok, endpoint }) => ({ id, label, created_at, last_ok, endpoint })) }
	};
}
