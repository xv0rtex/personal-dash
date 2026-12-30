// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { listMedia, readingHabit, tonight } from '#lib/server/ocio.ts';
import { integrations } from '#lib/server/config.ts';
import { feature } from '#lib/server/features.ts';
import { localParts } from '#lib/time.ts';
import { focusView } from '#lib/server/focus.ts';

export async function load() {
	const all = listMedia();
	const year = localParts().date.slice(0, 4);
	const done = all.filter((m) => m.status === 'done').sort((a, b) => b.finished_on!.localeCompare(a.finished_on!));
	const focus = feature('foco');
	return {
		reading: all.filter((m) => m.kind === 'libro' && m.status === 'current').sort((a, b) => b.updated_at - a.updated_at),
		pending: all.filter((m) => m.status === 'pending' || (m.kind === 'peli' && m.status === 'current')),
		done,
		year,
		habit: readingHabit(),
		films: integrations.tmdb(),
		focus: focus ? { on: true, busy: !!focusView().active } : { on: false, busy: false },
		tonight: await tonight()
	};
}
