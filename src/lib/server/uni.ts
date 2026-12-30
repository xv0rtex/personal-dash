// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// La uni y las fechas de entrega:
// - El calendario de la universidad (Google), donde están las entregas y los exámenes.
// - Las fechas de los proyectos (la entrega del proyecto y la de cada paso).
// - Los avisos: el día antes por la noche y el mismo día por la mañana, y los avisos
//   que pones dentro de un proyecto («el lunes avísame de seguir con el TFG»).
import { feature } from './features';
import { db, getSetting, setSetting } from './db';
import { integrations } from './config';
import { canNotify, once, send } from './notify';
import { dueReminders, getProject, markReminder, projectBySource, projectDeadlines, updateProject, type ProjectArea } from './projects';
import { addDays, hhmmToMinutes, localParts } from '#lib/time.ts';
import { dueLoad, type DueLoad } from '#lib/projects.ts';

// ---- Ajustes --------------------------------------------------------------------------

export type DeadlineSettings = {
	/** Calendario de Google de la uni ('' = ninguno) */
	calendarId: string;
	/** Aviso el día antes a esta hora ('' = sin aviso) */
	dayBefore: string;
	/** Aviso el mismo día a esta hora ('' = sin aviso) */
	sameDay: string;
};

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

export function deadlineSettings(): DeadlineSettings {
	return {
		calendarId: getSetting('uni.calendarId'),
		dayBefore: getSetting('deadlines.dayBefore', '20:00'),
		sameDay: getSetting('deadlines.sameDay', '09:00')
	};
}

export function saveDeadlineSettings(s: Partial<DeadlineSettings>) {
	if (s.calendarId !== undefined) setSetting('uni.calendarId', String(s.calendarId).trim().slice(0, 300));
	for (const k of ['dayBefore', 'sameDay'] as const) {
		const v = s[k];
		if (v === undefined) continue;
		if (v !== '' && !HHMM.test(v)) throw new Error('Hora no válida (HH:MM)');
		setSetting(`deadlines.${k}`, v);
	}
}

// ---- Fechas que vencen ----------------------------------------------------------------

export type DeadlineKind = 'exam' | 'entrega' | 'event' | 'step' | 'project';
export const DEADLINE_LABEL: Record<DeadlineKind, string> = {
	exam: 'Examen',
	entrega: 'Entrega',
	event: 'Uni',
	step: 'Paso',
	project: 'Entrega'
};

export type Deadline = {
	/** Único y estable (para no avisar dos veces) */
	key: string;
	date: string;
	/** HH:MM si tiene hora (exámenes del calendario) */
	time: string | null;
	title: string;
	kind: DeadlineKind;
	source: 'calendar' | 'project' | 'cerebro';
	area: ProjectArea;
	project_id: number | null;
	project: string | null;
	link: string | null;
	/** Si es la entrega de un proyecto: los pasos que quedan y si el ritmo llega */
	load?: DueLoad;
	/** Del cerebro: la nota del wiki con ese `plazo` */
	note?: string | null;
};

/** Área del vault (lista) → área del dashboard */
function vaultArea(areas: string[]): ProjectArea {
	if (areas.includes('uni')) return 'uni';
	if (areas.includes('trabajo')) return 'trabajo';
	return 'personal';
}

/**
 * Los `plazo` del wiki (cerebro-lector, sin lo privado). Si un proyecto del dashboard está
 * enlazado a esa nota y ya tiene fecha de entrega, manda la del dashboard y no sale dos veces.
 */
async function cerebroDeadlines(from: string, to: string): Promise<Deadline[]> {
	const { cerebroActive, noteForProject, projectNotes } = await import('./cerebro');
	if (!cerebroActive()) return [];
	const { plazosProximos } = await import('./cerebro-lector');
	const today = localParts().date;
	const list = plazosProximos(Math.max(0, daysBetweenDates(today, to)), { pasados: Math.max(0, daysBetweenDates(from, today)) });
	if (!list.length) return [];
	const notes = projectNotes();
	const { listProjects } = await import('./projects');
	const projects = feature('proyectos') ? listProjects().filter((p) => p.status !== 'done') : [];
	const byNote = new Map<string, (typeof projects)[number]>();
	for (const p of projects) {
		const l = noteForProject(p, notes);
		if (l) byNote.set(l.path, p);
	}
	const out: Deadline[] = [];
	for (const n of list) {
		const p = byNote.get(n.path);
		if (p?.due_date) continue;
		out.push({
			key: `cerebro:${n.path}`,
			date: n.plazo,
			time: null,
			title: n.titulo,
			kind: 'project',
			source: 'cerebro',
			area: p?.area ?? vaultArea(n.area),
			project_id: p?.id ?? null,
			project: p?.title ?? null,
			link: null,
			note: n.path
		});
	}
	return out;
}

const daysBetweenDates = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

/** Examen, entrega u otra cosa, por el título del evento. */
export function classify(title: string): 'exam' | 'entrega' | 'event' {
	const t = title.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
	// «Entrega del trabajo final» es una entrega aunque diga «final»
	if (/\b(entrega|entregar|deadline|plazo)\b/.test(t)) return 'entrega';
	if (/\b(examen|examenes|parcial|final|prueba|test|recuperacion|control)\b/.test(t)) return 'exam';
	if (/\b(practica|trabajo|memoria|tarea|proyecto|informe|defensa)\b/.test(t)) return 'entrega';
	return 'event';
}

/** Entregas y exámenes del calendario de la uni entre dos días (incluidos). */
export async function uniCalendarDeadlines(from: string, to: string): Promise<Deadline[]> {
	if (!feature('uni')) return [];
	const { calendarId } = deadlineSettings();
	if (!calendarId || !integrations.google()) return [];
	const { isConnected, listEvents } = await import('./integrations/google');
	if (!isConnected()) return [];
	// Las fechas de los proyectos que copiamos ahí ya salen como proyecto: no las contamos dos veces
	const { ownEventIds } = await import('./projectcal');
	const own = ownEventIds();
	const events = (await listEvents(from, to, [calendarId])).filter((e) => !own.has(e.id) && !own.has(e.recurringEventId ?? ''));
	return events
		.map<Deadline>((e) => {
			const lp = e.allDay ? null : localParts(new Date(e.start));
			const date = lp ? lp.date : e.start.slice(0, 10);
			const time = lp ? `${String(lp.hour).padStart(2, '0')}:${String(lp.minute).padStart(2, '0')}` : null;
			return {
				key: `cal:${e.id}`,
				date,
				time,
				title: e.title,
				kind: classify(e.title),
				source: 'calendar',
				area: 'uni',
				project_id: null,
				project: null,
				link: e.htmlLink
			};
		})
		.filter((d) => d.date >= from && d.date <= to);
}

/**
 * Todo lo que vence en los próximos `days` días (y lo de proyectos que ya se pasó en las
 * últimas dos semanas sin hacer). Por fecha y hora.
 */
export async function upcomingDeadlines(opts: { days?: number; area?: ProjectArea; overdue?: boolean } = {}): Promise<Deadline[]> {
	const today = localParts().date;
	const to = addDays(today, opts.days ?? 60);
	const fromProjects = opts.overdue === false ? today : addDays(today, -14);
	const fromProj: Deadline[] = projectDeadlines(fromProjects, to).map((d) => ({
		key: d.kind === 'step' ? `step:${d.item_id}` : `proj:${d.project_id}`,
		date: d.date,
		time: null,
		title: d.kind === 'project' ? d.project : d.text,
		kind: d.kind,
		source: 'project',
		area: d.area,
		project_id: d.project_id,
		project: d.project,
		link: null
	}));
	const cal = opts.area && opts.area !== 'uni' ? [] : await uniCalendarDeadlines(today, to).catch((e) => {
		console.error('[uni] calendario:', e instanceof Error ? e.message : e);
		return [] as Deadline[];
	});
	// Eventos que ya tienen proyecto: se enlazan, la fecha manda el calendario (si lo mueven, el
	// proyecto se mueve con él) y no sale dos veces (como evento y como entrega del proyecto)
	const linked = new Set<number>();
	for (const d of cal) {
		const p = projectBySource(d.key);
		if (!p) continue;
		d.project_id = p.id;
		d.project = p.title;
		linked.add(p.id);
		if (p.due_date !== d.date && p.status !== 'done') {
			try {
				updateProject(p.id, { due_date: d.date });
			} catch {
				/* fecha rara: se deja */
			}
		}
	}
	const own = fromProj.filter((d) => !(d.kind === 'project' && d.project_id !== null && linked.has(d.project_id)));
	const brain = await cerebroDeadlines(fromProjects, to).catch((e) => {
		console.error('[cerebro] plazos:', e instanceof Error ? e.message : e);
		return [] as Deadline[];
	});
	const out = [...[...own, ...brain].filter((d) => !opts.area || d.area === opts.area), ...cal].sort(
		(a, b) => a.date.localeCompare(b.date) || (a.time ?? '').localeCompare(b.time ?? '')
	);
	// La carga real: en la entrega de un proyecto (o el examen enlazado a uno), los pasos que quedan
	for (const d of out) {
		if (d.kind === 'step' || d.project_id === null) continue;
		const p = getProject(d.project_id);
		if (p && p.status !== 'done') d.load = dueLoad(p, d.date);
	}
	return out;
}

/** Texto corto para el contexto de Claude: lo que vence esta semana. */
export async function deadlinesContext(days = 7): Promise<string> {
	const list = await upcomingDeadlines({ days, overdue: true }).catch(() => [] as Deadline[]);
	if (!list.length) return '';
	const today = localParts().date;
	return list
		.slice(0, 15)
		.map((d) => {
			const left = daysBetweenDates(today, d.date);
			const when = d.date < today ? `${d.date} (¡pasada!)` : `${d.date} (${left === 0 ? 'hoy' : left === 1 ? 'mañana' : `quedan ${left} días`})`;
			const what =
				d.source === 'cerebro'
					? `Plazo de «${d.title}» (${d.note}, del cerebro)`
					: d.source === 'project'
						? d.kind === 'project'
							? `Entrega del proyecto «${d.title}»`
							: `«${d.title}» (paso de ${d.project})`
						: `${DEADLINE_LABEL[d.kind]}: ${d.title}`;
			const load = d.load && d.load.state !== 'none' ? ` (${d.load.label}${d.load.state === 'behind' ? '; VA TARDE' : ''}${d.load.pace ? `; para llegar: ${d.load.pace}` : ''})` : '';
			return `- ${when}${d.time ? ` ${d.time}` : ''} · ${what}${d.area === 'uni' ? ' [uni]' : d.area === 'trabajo' ? ' [trabajo]' : ''}${load}`;
		})
		.join('\n');
}

// ---- Avisos ---------------------------------------------------------------------------

let lastCheck = 0;

function noticeFor(d: Deadline, when: 'mañana' | 'hoy') {
	const at = d.time ? ` a las ${d.time}` : '';
	const lead = when === 'mañana' ? 'Mañana' : 'Hoy';
	let title: string;
	let body: string;
	if (d.source === 'cerebro') {
		title = `${lead} vence el plazo de ${d.title}`;
		body = when === 'mañana' ? 'Es el plazo que tiene en tu cerebro. Mira qué te queda.' : '¡Último día! (plazo de tu cerebro)';
		return { title, body, path: d.project_id ? `/proyectos/${d.project_id}` : `/cerebro?nota=${encodeURIComponent(d.note ?? '')}` };
	}
	if (d.source === 'calendar') {
		title = `${lead}${at}: ${d.kind === 'event' ? d.title : `${DEADLINE_LABEL[d.kind].toLowerCase()}`}`;
		body = d.kind === 'event' ? 'Del calendario de la uni' : d.title;
	} else if (d.kind === 'project') {
		title = `${lead} es la entrega de ${d.title}`;
		body = when === 'mañana' ? 'Mira qué te queda por hacer.' : '¡Último día!';
	} else {
		title = `${lead} vence un paso de ${d.project}`;
		body = d.title;
	}
	return { title, body, path: d.project_id ? `/proyectos/${d.project_id}` : '/proyectos?area=uni' };
}

/** Avisos de entregas y exámenes: el día antes y el mismo día. Lo llama el planificador. */
export async function checkDeadlines(now = Date.now()) {
	if (now - lastCheck < 55_000) return;
	lastCheck = now;
	if (!canNotify()) return;
	const s = deadlineSettings();
	if (!s.dayBefore && !s.sameDay) return;
	const lp = localParts(new Date(now));
	const nowMin = lp.hour * 60 + lp.minute;
	const tomorrow = addDays(lp.date, 1);
	const list = (await upcomingDeadlines({ days: 1, overdue: false })).filter((d) => d.date === lp.date || d.date === tomorrow);
	for (const d of list) {
		if (d.date === tomorrow && s.dayBefore && nowMin >= hhmmToMinutes(s.dayBefore) && once(`dl:before:${d.key}:${d.date}`)) {
			await send({ kind: 'entrega', group: `entrega:${d.key}`, ...noticeFor(d, 'mañana') }).catch((e) => console.error('[entregas]', e));
		}
		if (d.date === lp.date && s.sameDay) {
			// Si es a primera hora (un examen a las 8:30), el aviso llega hora y media antes
			let at = hhmmToMinutes(s.sameDay);
			if (d.time) at = Math.min(at, Math.max(0, hhmmToMinutes(d.time) - 90));
			const started = d.time ? nowMin >= hhmmToMinutes(d.time) : false;
			if (nowMin >= at && !started && once(`dl:day:${d.key}:${d.date}`)) {
				await send({ kind: 'entrega', group: `entrega:${d.key}`, ...noticeFor(d, 'hoy') }).catch((e) => console.error('[entregas]', e));
			}
		}
	}
}

/**
 * Avisos de los proyectos que ya tocan: mensaje o, si lo pediste, llamada de Claude.
 * Se ejecuta antes que las llamadas programadas para que la llamada salga en el mismo tick.
 */
export async function runProjectReminders(now = Date.now()) {
	const due = dueReminders(now);
	if (!due.length) return;
	const { callsEnabled } = await import('./calls');
	for (const r of due) {
		const p = getProject(r.project_id);
		if (!p) {
			markReminder(r.id, 'failed');
			continue;
		}
		// Si el dashboard estuvo parado mucho rato, avisa igual pero diciendo que llega tarde
		const late = now - r.at > 30 * 60_000;
		if (r.call && !late && callsEnabled()) {
			db.prepare('INSERT INTO scheduled_calls (at, reason, kind, status, created_at) VALUES (?, ?, ?, ?, ?)').run(
				now,
				r.item_id
					? `Aviso que te pidió sobre el paso «${r.text}» del proyecto «${p.title}». Recuérdaselo, dile cómo va el proyecto (pasos hechos y lo próximo) y, si ya lo ha hecho, márcalo como hecho con check_project_step.`
					: `Aviso que te pidió sobre el proyecto «${p.title}»: ${r.text}. Recuérdaselo, dile cómo va (pasos hechos y lo próximo) y pregúntale si quiere apuntar algo.`,
				'project',
				'pending',
				now
			);
			markReminder(r.id, 'sent');
			continue;
		}
		if (!canNotify()) {
			markReminder(r.id, 'failed');
			continue;
		}
		try {
			const body = r.item_id ? `Paso pendiente: ${r.text}` : r.text;
			await send({ kind: 'proyecto', ...(r.item_id ? { step: { itemId: r.item_id, text: r.text } } : {}), title: p.title, body: late ? `${body}\n(Aviso con retraso)` : body, path: `/proyectos/${p.id}`, timed: true });
			markReminder(r.id, 'sent');
		} catch (e) {
			console.error('[avisos de proyecto]', e);
			markReminder(r.id, 'failed');
		}
	}
}
