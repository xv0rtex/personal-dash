// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Seguimiento de pendientes: lo que tienes apuntado en Proyectos y no mueves. En las llamadas
// programadas Claude te lo recuerda, apunta lo que contestas («a finales de noviembre», «ya está»)
// y no vuelve a insistir hasta entonces. Lo que dijiste se guarda en el proyecto y en la memoria
// hasta que lo termines.
import { db, getSetting, setSetting } from './db';
import { feature } from './features';
import { addItem, getProject, listProjects, normDate, updateProject, type Project } from './projects';
import { addDays, localParts, shortDate } from '#lib/time.ts';

export type FollowSettings = { enabled: boolean; perCall: number; idleDays: number };

export const followSettings = (): FollowSettings => ({
	enabled: getSetting('followups.enabled', '1') === '1',
	perCall: Math.min(Math.max(Number(getSetting('followups.perCall', '2')) || 2, 1), 5),
	idleDays: Math.min(Math.max(Number(getSetting('followups.idleDays', '7')) || 7, 1), 60)
});

export function saveFollowSettings(s: Partial<FollowSettings>) {
	if (typeof s.enabled === 'boolean') setSetting('followups.enabled', s.enabled ? '1' : '0');
	if (Number.isFinite(Number(s.perCall))) setSetting('followups.perCall', String(Math.min(Math.max(Math.round(Number(s.perCall)), 1), 5)));
	if (Number.isFinite(Number(s.idleDays))) setSetting('followups.idleDays', String(Math.min(Math.max(Math.round(Number(s.idleDays)), 1), 60)));
}

export type Followup = {
	project_id: number;
	title: string;
	status: Project['status'];
	next_step: string | null;
	/** Días sin tocarlo */
	idle: number;
	due_date: string | null;
	/** Lo último que dijiste cuando se te preguntó, y cuándo */
	said: string | null;
	said_at: number | null;
	/** Veces que se te ha recordado ya */
	asked: number;
};

const lastTouch = (p: Project) => Math.max(p.updated_at, p.last_log_at ?? 0, p.follow_said_at ?? 0, p.created_at);

/**
 * Lo que toca recordar: proyectos sin terminar que llevan días parados y cuya fecha de «no me
 * insistas hasta…» ya ha llegado. Primero los que hace más que no se mencionan.
 */
export function pendingFollowups(limit = followSettings().perCall, now = Date.now()): Followup[] {
	if (!feature('proyectos')) return [];
	const { idleDays } = followSettings();
	const today = localParts(new Date(now)).date;
	return listProjects()
		.filter((p) => p.status !== 'done')
		.filter((p) => !p.follow_until || p.follow_until <= today)
		.map((p) => ({ p, idle: Math.floor((now - lastTouch(p)) / 86_400_000) }))
		// Si dijiste una fecha y ha llegado, toca aunque lo hayas tocado hace poco
		.filter(({ p, idle }) => idle >= idleDays || (p.follow_until !== null && p.follow_until <= today))
		// No el mismo dos días seguidos
		.filter(({ p }) => !p.follow_at || now - p.follow_at > 20 * 3_600_000)
		.sort((a, b) => (a.p.follow_at ?? 0) - (b.p.follow_at ?? 0) || b.idle - a.idle)
		.slice(0, limit)
		.map(({ p, idle }) => ({
			project_id: p.id,
			title: p.title,
			status: p.status,
			next_step: p.next_step,
			idle,
			due_date: p.due_date,
			said: p.follow_note,
			said_at: p.follow_said_at,
			asked: p.follow_count
		}));
}

/** Para Claude (get_followups): lo que tiene que recordarte ahora. Lo deja apuntado como mencionado. */
export function takeFollowups(): string {
	if (!followSettings().enabled) return 'El seguimiento de pendientes está apagado.';
	const list = pendingFollowups();
	if (!list.length) return 'Nada que recordarle hoy: no hay proyectos parados pendientes de seguimiento.';
	const now = Date.now();
	const mark = db.prepare('UPDATE projects SET follow_at = ?, follow_count = follow_count + 1 WHERE id = ?');
	for (const f of list) mark.run(now, f.project_id);
	const state = { idea: 'idea apuntada, sin empezar', progress: 'en marcha', waiting: 'esperando', done: 'hecho' } as const;
	return JSON.stringify({
		que_hacer:
			'Recuérdale cada uno en una frase y pregúntale cuándo lo va a hacer (o si lo quita). Guarda SIEMPRE lo que conteste con project_followup: una fecha o «a finales de mes» → until; «ya está hecho» → done=true; «quítalo» → usa update_project/quitar; un «gracias, se me había olvidado» → solo said.',
		pendientes: list.map((f) => ({
			project_id: f.project_id,
			titulo: f.title,
			estado: state[f.status],
			dias_parado: f.idle,
			...(f.next_step ? { siguiente_paso: f.next_step } : {}),
			...(f.due_date ? { entrega: f.due_date } : {}),
			...(f.said ? { la_ultima_vez_dijo: f.said, cuando_lo_dijo: f.said_at ? shortDate(localParts(new Date(f.said_at)).date) : undefined } : {}),
			...(f.asked ? { veces_recordado: f.asked } : {})
		}))
	});
}

function memoryText(p: Project, said: string, until: string | null) {
	const day = shortDate(localParts().date);
	return `Proyecto «${p.title}» (pendiente): el ${day} dijo: «${said}»${until ? `. No insistir hasta el ${shortDate(until)}` : ''}.`;
}

/** Guarda lo que contestaste sobre un pendiente. Devuelve lo que había antes (para deshacer). */
export async function saveFollowup(id: number, input: { said: string; until?: string | null; done?: boolean }) {
	const p = getProject(id);
	if (!p) throw new Error('Ese proyecto no existe');
	const said = String(input.said ?? '').trim().slice(0, 300);
	if (!said && !input.done) throw new Error('Falta lo que ha dicho');
	const today = localParts().date;
	let until = normDate(input.until);
	// Sin fecha: no se le vuelve a preguntar hasta dentro de unos días
	if (!until && !input.done) until = addDays(today, 4);
	if (until && until > addDays(today, 365)) until = addDays(today, 365);
	const before = { follow_note: p.follow_note, follow_until: p.follow_until, follow_said_at: p.follow_said_at, follow_note_id: p.follow_note_id, status: p.status, done_at: p.done_at, updated_at: p.updated_at };
	const now = Date.now();
	let noteId = p.follow_note_id;
	if (input.done) {
		updateProject(id, { status: 'done' });
		clearFollowup(id);
		return { project: getProject(id)!, before, until: null, log_id: null };
	}
	const { cerebroActive } = await import('./cerebro');
	if (cerebroActive()) {
		// Con el cerebro, nada al vault: «no insistir hasta…» es estado del dashboard, no conocimiento.
		// Vive en el proyecto (follow_note/follow_until), en su diario y en el contexto de cada llamada.
		noteId = null;
	} else if (feature('memoria')) {
		const mem = await import('./memory');
		const text = memoryText(p, said, until);
		try {
			if (noteId && mem.getNote(noteId)) mem.updateNote(noteId, { text }, 'auto', 'Seguimiento de un pendiente');
			else noteId = mem.addNote(text, 'proyectos', 'auto', 'Seguimiento de un pendiente').id;
		} catch {
			/* la memoria es un extra: el seguimiento se guarda igual */
		}
	}
	db.prepare('UPDATE projects SET follow_note = ?, follow_until = ?, follow_said_at = ?, follow_note_id = ? WHERE id = ?').run(said, until, now, noteId, id);
	const log = addItem(id, 'log', `Seguimiento: «${said}»${until && input.until ? ` (hasta el ${shortDate(until)})` : ''}`);
	return { project: getProject(id)!, before, until, log_id: log.id };
}

/** Quita el seguimiento de un proyecto (al terminarlo o a mano) y su nota de memoria. */
export function clearFollowup(id: number) {
	const p = getProject(id);
	if (!p) return;
	if (p.follow_note_id) {
		import('./memory')
			.then((m) => {
				if (m.getNote(p.follow_note_id!)) m.deleteNote(p.follow_note_id!, 'auto', 'El pendiente ya está resuelto');
			})
			.catch(() => {});
	}
	db.prepare('UPDATE projects SET follow_note = NULL, follow_until = NULL, follow_said_at = NULL, follow_note_id = NULL WHERE id = ?').run(id);
}

/** Lo que se añade al motivo de una llamada programada para que Claude haga el seguimiento. */
export function followupReason(): string {
	if (!followSettings().enabled || !pendingFollowups(1).length) return '';
	return ' Además, antes de despedirte haz el seguimiento de pendientes: llama a get_followups, recuérdale lo que devuelva, pregúntale cuándo lo va a hacer y guarda lo que conteste con project_followup.';
}
