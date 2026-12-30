// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { allNotes, memoryChanges, TOPIC_LABEL, TOPICS } from '#lib/server/memory.ts';
import { autoMemoryEnabled } from '#lib/server/memory-review.ts';
import { integrations } from '#lib/server/config.ts';
import { cerebroActive } from '#lib/server/cerebro.ts';
import { inboxLines } from '#lib/server/cerebro-lector.ts';
import { CHANNEL, listTalks, openThreads, waiting } from '#lib/server/talk.ts';
import { getSetting } from '#lib/server/db.ts';

export function load() {
	const cerebro = cerebroActive();
	return {
		talks: listTalks(40).map((t) => ({ id: t.id, at: t.at, via: CHANNEL[t.source] ?? t.source, summary: t.summary, private: !!t.private })),
		threads: [...waiting(), ...openThreads()].map((t) => ({ id: t.id, topic: t.topic, question: t.question, from: t.from_date, private: !!t.private, asked: t.status === 'preguntado' })),
		learned: cerebro ? inboxLines(40) : [],
		notes: allNotes(),
		changes: memoryChanges(40),
		auto: autoMemoryEnabled(),
		claude: integrations.claude(),
		cerebro,
		exported: getSetting('cerebro.memoryExported', ''),
		topics: TOPICS.map((t) => ({ id: t, label: TOPIC_LABEL[t] }))
	};
}
