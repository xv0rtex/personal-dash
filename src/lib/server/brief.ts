// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Reúne los datos del día para el resumen (brief-rules.ts los ordena).
import { buildBrief, type Brief } from './brief-rules';
import { isWorkEvent } from './context';
import type { Dashboard } from './dashboard';
import { feature } from './features';
import { ownEventIds } from './projectcal';
import { servicesForClaude } from './services';
import { MODE_LABEL } from './trips';
import { upcomingDeadlines, type Deadline } from './uni';
import { localParts } from '#lib/time.ts';

export async function dayBrief(d: Dashboard): Promise<Brief> {
	// Si el calendario de la uni tarda, el resumen no espera
	const deadlines = feature('proyectos')
		? await Promise.race([upcomingDeadlines({ days: 7 }), new Promise<Deadline[]>((r) => setTimeout(() => r([]), 2500))]).catch(() => [] as Deadline[])
		: [];
	const own = ownEventIds();
	const lab = d.homelab.status === 'ok' ? d.homelab.data : null;
	return buildBrief({
		now: localParts(),
		// Las fechas de los proyectos copiadas al calendario ya salen como entregas
		events: d.agenda.status === 'ok' ? d.agenda.data.filter((e) => !isWorkEvent(e) && !own.has(e.id)) : null,
		trip: d.trip.status === 'ok' && d.trip.data ? { date: d.trip.data.date, legs: d.trip.data.legs.map((l) => ({ ...l, mode: MODE_LABEL[l.mode] })) } : null,
		todos: d.todos.status === 'ok' ? d.todos.data.flatMap((l) => l.items).filter((i) => i.status === 'needs_action') : [],
		deadlines: deadlines.map((x) => ({ ...x, behind: x.load?.state === 'behind' })),
		habits: d.habits.filter((h) => h.scheduledToday && !h.doneToday),
		// Una máquina y su servicio pueden llamarse igual: una vez basta
		down: [...new Set([
			...(feature('homelab') ? servicesForClaude().filter((s) => s.estado === 'caído').map((s) => s.nombre) : []),
			...(lab?.guests.down.map((g) => g.name) ?? []),
			...(lab?.nodes.filter((n) => !n.online).map((n) => n.name) ?? []),
			...(d.servers ?? []).filter((s) => !s.ok).map((s) => s.name)
		])],
		importantMail: d.mail?.important ?? 0
	});
}
