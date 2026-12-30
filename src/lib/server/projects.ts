// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Proyectos: ideas que apuntas sobre la marcha y luego empiezas, aparcas o terminas.
import { db } from './db';
import { AREAS, MODES, type ProjectMode, SIZES, STATUSES, type ProjectArea, type ProjectSize, type ProjectStatus } from '#lib/projects.ts';

export { AREA_LABEL, AREAS, MODE_LABEL, MODES, SIZE_LABEL, SIZES, STATUS_LABEL, STATUSES, type ProjectArea, type ProjectMode, type ProjectSize, type ProjectStatus } from '#lib/projects.ts';

export type Project = {
	id: number;
	title: string;
	notes: string | null;
	next_step: string | null;
	status: ProjectStatus;
	/** Personal o de la uni */
	area: ProjectArea;
	/** Fecha de entrega del proyecto (YYYY-MM-DD) */
	due_date: string | null;
	/** Si se creó desde un evento del calendario: «cal:<id>» */
	source_ref: string | null;
	size: ProjectSize | null;
	/** Simple (una lista de pasos) o por fases */
	mode: ProjectMode;
	tags: string[];
	link: string | null;
	created_at: number;
	updated_at: number;
	started_at: number | null;
	done_at: number | null;
	/** Seguimiento en las llamadas: lo último que dijiste de él, cuándo, y hasta qué día no insistir */
	follow_note: string | null;
	follow_until: string | null;
	follow_said_at: number | null;
	/** Última vez que se te recordó, y cuántas van */
	follow_at: number | null;
	follow_count: number;
	follow_note_id: number | null;
	/** Pasos del proyecto (para la barra de progreso) */
	steps_total: number;
	steps_done: number;
	/** Último apunte en el diario */
	last_log_at: number | null;
	/** Lo próximo que vence: el paso pendiente con fecha más cercana o la entrega del proyecto */
	next_due: { date: string; text: string } | null;
	/** Avisos pendientes */
	reminders_pending: number;
	/** Por fases: cuántas hay, cuántas completadas y la que toca ahora */
	phases_total: number;
	phases_done: number;
	current_phase: { id: number; title: string; index: number; due: string | null; steps_total: number; steps_done: number } | null;
};

type Row = Omit<Project, 'tags' | 'steps_total' | 'steps_done' | 'last_log_at' | 'next_due' | 'reminders_pending' | 'phases_total' | 'phases_done' | 'current_phase'> & { tags: string | null; position: number };
type Stats = {
	steps_total: number;
	steps_done: number;
	last_log_at: number | null;
	step_due: string | null;
	step_due_text: string | null;
	reminders_pending: number;
	phases_total: number;
	phases_done: number;
	current_phase: Project['current_phase'];
};

const NO_STATS: Stats = { steps_total: 0, steps_done: 0, last_log_at: null, step_due: null, step_due_text: null, reminders_pending: 0, phases_total: 0, phases_done: 0, current_phase: null };

function stats(id?: number): Map<number, Stats> {
	const where = id === undefined ? '' : 'WHERE project_id = ?';
	const args = id === undefined ? [] : [id];
	const rows = db
		.prepare(
			`SELECT project_id,
				SUM(kind = 'step') AS steps_total,
				SUM(kind = 'step' AND done = 1) AS steps_done,
				MAX(CASE WHEN kind = 'log' THEN created_at END) AS last_log_at,
				MIN(CASE WHEN kind = 'step' AND done = 0 THEN due END) AS step_due,
				SUM(kind = 'phase') AS phases_total,
				SUM(kind = 'phase' AND done = 1) AS phases_done
			 FROM project_items ${where} GROUP BY project_id`
		)
		.all(...args) as (Stats & { project_id: number })[];
	const out = new Map<number, Stats>();
	const dueText = db.prepare("SELECT text FROM project_items WHERE project_id = ? AND kind = 'step' AND done = 0 AND due = ? ORDER BY position LIMIT 1");
	for (const r of rows)
		out.set(r.project_id, {
			steps_total: r.steps_total ?? 0,
			steps_done: r.steps_done ?? 0,
			last_log_at: r.last_log_at ?? null,
			step_due: r.step_due ?? null,
			step_due_text: r.step_due ? ((dueText.get(r.project_id, r.step_due) as { text: string } | undefined)?.text ?? null) : null,
			reminders_pending: 0,
			phases_total: r.phases_total ?? 0,
			phases_done: r.phases_done ?? 0,
			current_phase: null
		});
	// La fase que toca: la primera sin completar (con sus pasos)
	const phases = db
		.prepare(`SELECT id, project_id, text, due, done, position FROM project_items WHERE kind = 'phase' ${id === undefined ? '' : 'AND project_id = ?'} ORDER BY project_id, position, id`)
		.all(...args) as { id: number; project_id: number; text: string; due: string | null; done: number }[];
	const phaseSteps = db.prepare("SELECT COUNT(*) AS t, SUM(done = 1) AS d FROM project_items WHERE kind = 'step' AND phase_id = ?");
	const seen = new Map<number, number>();
	for (const ph of phases) {
		const idx = (seen.get(ph.project_id) ?? 0) + 1;
		seen.set(ph.project_id, idx);
		const s = out.get(ph.project_id);
		if (!s || s.current_phase || ph.done) continue;
		const c = phaseSteps.get(ph.id) as { t: number; d: number | null };
		s.current_phase = { id: ph.id, title: ph.text, index: idx, due: ph.due, steps_total: c.t, steps_done: c.d ?? 0 };
	}
	const rem = db
		.prepare(`SELECT project_id, COUNT(*) AS n FROM project_reminders WHERE status = 'pending' ${id === undefined ? '' : 'AND project_id = ?'} GROUP BY project_id`)
		.all(...args) as { project_id: number; n: number }[];
	for (const r of rem) {
		const s = out.get(r.project_id) ?? { ...NO_STATS };
		s.reminders_pending = r.n;
		out.set(r.project_id, s);
	}
	return out;
}

const toProject = ({ position: _p, ...r }: Row, s: Stats = NO_STATS): Project => {
	const { step_due, step_due_text, ...rest } = s;
	const mode: ProjectMode = r.mode === 'phases' ? 'phases' : 'simple';
	// En los proyectos simples las fases (si las hubo) no cuentan: se guardan por si vuelves a fases
	if (mode === 'simple') Object.assign(rest, { phases_total: 0, phases_done: 0, current_phase: null });
	// Lo que vence antes: un paso, la fase que toca o la entrega del proyecto (si no está terminado)
	let next_due: Project['next_due'] = null;
	if (r.status !== 'done') {
		const cands: { date: string; text: string }[] = [];
		if (step_due) cands.push({ date: step_due, text: step_due_text ?? 'Paso' });
		if (mode === 'phases' && rest.current_phase?.due) cands.push({ date: rest.current_phase.due, text: `Fase: ${rest.current_phase.title}` });
		if (r.due_date) cands.push({ date: r.due_date, text: 'Entrega' });
		next_due = cands.sort((a, b) => a.date.localeCompare(b.date))[0] ?? null;
	}
	return { ...r, mode, area: (AREAS as readonly string[]).includes(r.area) ? (r.area as ProjectArea) : 'personal', tags: r.tags ? r.tags.split(',').filter(Boolean) : [], ...rest, next_due };
};

export function listProjects(): Project[] {
	const rows = db.prepare('SELECT * FROM projects ORDER BY position, id DESC').all() as Row[];
	const st = stats();
	return rows.map((r) => toProject(r, st.get(r.id)));
}

export function getProject(id: number): Project | null {
	const r = db.prepare('SELECT * FROM projects WHERE id = ?').get(id) as Row | undefined;
	return r ? toProject(r, stats(id).get(id)) : null;
}

/** Fila tal cual (para deshacer un borrado). */
export function rawProject(id: number): Row | null {
	return (db.prepare('SELECT * FROM projects WHERE id = ?').get(id) as Row | undefined) ?? null;
}

export type ProjectInput = {
	title?: string;
	notes?: string | null;
	next_step?: string | null;
	status?: ProjectStatus;
	size?: ProjectSize | null;
	tags?: string[] | string | null;
	link?: string | null;
	area?: ProjectArea;
	due_date?: string | null;
	source_ref?: string | null;
	mode?: ProjectMode;
};

const clean = (v: unknown, max: number): string | null => {
	if (typeof v !== 'string') return null;
	const s = v.trim().slice(0, max);
	return s || null;
};

function normTags(t: ProjectInput['tags']): string | null {
	const arr = Array.isArray(t) ? t : typeof t === 'string' ? t.split(',') : [];
	const out = [...new Set(arr.map((x) => String(x).trim().toLowerCase().replace(/,/g, '').slice(0, 24)).filter(Boolean))].slice(0, 6);
	return out.length ? out.join(',') : null;
}

function normLink(v: unknown): string | null {
	const s = clean(v, 500);
	if (!s) return null;
	try {
		const u = new URL(/^[a-z]+:\/\//i.test(s) ? s : `https://${s}`);
		return u.protocol === 'http:' || u.protocol === 'https:' ? u.toString() : null;
	} catch {
		return null;
	}
}

/** «2026-10-20» válida (o null si viene vacía). Lanza si no es una fecha. */
export function normDate(v: unknown): string | null {
	if (v === null || v === undefined || v === '') return null;
	const s = String(v).trim().slice(0, 10);
	const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
	if (!m) throw new Error('Fecha no válida (usa AAAA-MM-DD)');
	const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
	if (d.getUTCMonth() !== +m[2] - 1 || +m[1] < 2000 || +m[1] > 2100) throw new Error('Fecha no válida');
	return s;
}

/** Valida y normaliza. Lanza Error con un mensaje legible si algo no cuadra. */
export function validate(input: ProjectInput, partial: boolean): Record<string, unknown> {
	const out: Record<string, unknown> = {};
	if (input.title !== undefined || !partial) {
		const t = clean(input.title, 120);
		if (!t) throw new Error('Ponle un nombre al proyecto');
		out.title = t;
	}
	// «La idea»: el texto largo del proyecto
	if (input.notes !== undefined) out.notes = clean(input.notes, 20000);
	if (input.next_step !== undefined) out.next_step = clean(input.next_step, 200);
	if (input.status !== undefined) {
		if (!STATUSES.includes(input.status)) throw new Error('Estado no válido');
		out.status = input.status;
	}
	if (input.size !== undefined) {
		if (input.size !== null && !SIZES.includes(input.size)) throw new Error('Tamaño no válido');
		out.size = input.size;
	}
	if (input.tags !== undefined) out.tags = normTags(input.tags);
	if (input.link !== undefined) out.link = normLink(input.link);
	if (input.area !== undefined) {
		if (!AREAS.includes(input.area)) throw new Error('Tiene que ser personal, uni o trabajo');
		out.area = input.area;
	}
	if (input.due_date !== undefined) out.due_date = normDate(input.due_date);
	if (input.mode !== undefined) {
		if (!MODES.includes(input.mode)) throw new Error('Tiene que ser simple o por fases');
		out.mode = input.mode;
	}
	if (input.source_ref !== undefined) {
		const r = clean(input.source_ref, 300);
		if (r && !/^cal:[\w@.:-]+$/.test(r) && !/^taller:\d+$/.test(r)) throw new Error('Referencia no válida');
		out.source_ref = r;
	}
	return out;
}

/** El proyecto que se creó desde ese evento del calendario, si lo hay. */
export function projectBySource(ref: string): Project | null {
	const r = db.prepare('SELECT id FROM projects WHERE source_ref = ? ORDER BY id LIMIT 1').get(ref) as { id: number } | undefined;
	return r ? getProject(r.id) : null;
}

export function createProject(input: ProjectInput): Project {
	const v = validate(input, false);
	// Desde un evento del calendario: si ya hay proyecto para él, es ese
	if (v.source_ref) {
		const existing = projectBySource(v.source_ref as string);
		if (existing) return existing;
	}
	const now = Date.now();
	const status = (v.status as ProjectStatus) ?? 'idea';
	const r = db
		.prepare(
			`INSERT INTO projects (title, notes, next_step, status, size, tags, link, area, due_date, source_ref, position, created_at, updated_at, started_at, done_at, mode)
			 VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
		)
		.run(
			v.title,
			v.notes ?? null,
			v.next_step ?? null,
			status,
			v.size ?? null,
			v.tags ?? null,
			v.link ?? null,
			v.area ?? 'personal',
			v.due_date ?? null,
			v.source_ref ?? null,
			-now,
			now,
			now,
			status === 'progress' ? now : null,
			status === 'done' ? now : null,
			v.mode ?? 'simple'
		);
	return getProject(Number(r.lastInsertRowid))!;
}

export function updateProject(id: number, input: ProjectInput): Project {
	const before = getProject(id);
	if (!before) throw new Error('Ese proyecto ya no existe');
	const v = validate(input, true);
	const now = Date.now();
	if (v.status && v.status !== before.status) {
		// Al cambiar de estado sube arriba de su columna
		v.position = -now;
		if (v.status === 'progress' && !before.started_at) v.started_at = now;
		v.done_at = v.status === 'done' ? now : null;
	}
	// Terminado: ya no hay nada que recordar (la nota de memoria la quita followups.clearFollowup)
	if (v.status === 'done' && before.follow_note_id) {
		import('./followups').then((m) => m.clearFollowup(id)).catch(() => {});
	}
	v.updated_at = now;
	const keys = Object.keys(v);
	db.prepare(`UPDATE projects SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(...keys.map((k) => v[k]), id);
	// Al pasarlo a fases por primera vez, los pasos que ya tenía van a una «Fase 1»
	if (v.mode === 'phases' && before.mode !== 'phases') ensurePhase(id);
	return getProject(id)!;
}

/** Restaura columnas concretas tal cual estaban (deshacer). */
export function restoreProjectFields(id: number, fields: Record<string, unknown>) {
	const allowed = ['title', 'notes', 'next_step', 'status', 'size', 'tags', 'link', 'area', 'due_date', 'mode', 'source_ref', 'position', 'updated_at', 'started_at', 'done_at', 'follow_note', 'follow_until', 'follow_said_at', 'follow_note_id'];
	const keys = Object.keys(fields).filter((k) => allowed.includes(k));
	if (!keys.length) return;
	db.prepare(`UPDATE projects SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(...keys.map((k) => fields[k]), id);
}

export function deleteProject(id: number) {
	db.prepare('DELETE FROM projects WHERE id = ?').run(id);
	db.prepare('DELETE FROM project_items WHERE project_id = ?').run(id);
	db.prepare("DELETE FROM project_reminders WHERE project_id = ? AND status = 'pending'").run(id);
}

export function restoreProject(row: Row) {
	const cols = Object.keys(row);
	db.prepare(`INSERT OR REPLACE INTO projects (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`).run(
		...cols.map((k) => (row as Record<string, unknown>)[k])
	);
}

export function projectCounts(list = listProjects()) {
	const c = { idea: 0, progress: 0, waiting: 0, done: 0 } as Record<ProjectStatus, number>;
	for (const p of list) c[p.status]++;
	return c;
}

// ---- Dentro del proyecto: pasos y diario ------------------------------------------

export type ItemKind = 'step' | 'log' | 'phase';
export type ProjectItem = {
	id: number;
	project_id: number;
	kind: ItemKind;
	text: string;
	done: boolean;
	position: number;
	created_at: number;
	done_at: number | null;
	/** Fecha límite del paso o de la fase (YYYY-MM-DD) */
	due: string | null;
	/** La fase del paso (en los proyectos por fases) */
	phase_id: number | null;
	/** Al borrar una fase: los pasos que se quedaron sin ella (para deshacer) */
	moved?: number[];
};
type ItemRow = Omit<ProjectItem, 'done'> & { done: number };

const toItem = (r: ItemRow): ProjectItem => ({ ...r, done: r.done === 1 });
const touch = (projectId: number) => db.prepare('UPDATE projects SET updated_at = ? WHERE id = ?').run(Date.now(), projectId);

/** Pasos y fases en su orden, y diario del más nuevo al más viejo. */
export function listItems(projectId: number): { steps: ProjectItem[]; log: ProjectItem[]; phases: ProjectItem[] } {
	const rows = (db.prepare('SELECT * FROM project_items WHERE project_id = ?').all(projectId) as ItemRow[]).map(toItem);
	const ordered = (k: ItemKind) => rows.filter((r) => r.kind === k).sort((a, b) => a.position - b.position || a.id - b.id);
	return {
		steps: ordered('step'),
		phases: ordered('phase'),
		log: rows.filter((r) => r.kind === 'log').sort((a, b) => b.created_at - a.created_at || b.id - a.id)
	};
}

/** Que un proyecto por fases tenga al menos una: los pasos sueltos van a la primera */
export function ensurePhase(projectId: number) {
	let first = db.prepare("SELECT id FROM project_items WHERE project_id = ? AND kind = 'phase' ORDER BY position, id LIMIT 1").get(projectId) as { id: number } | undefined;
	if (!first) first = { id: addItem(projectId, 'phase', 'Fase 1').id };
	db.prepare("UPDATE project_items SET phase_id = ? WHERE project_id = ? AND kind = 'step' AND phase_id IS NULL").run(first.id, projectId);
	syncPhase(first.id);
}

/** La fase en la que cae un paso nuevo sin fase: la que toca (o la última) */
function defaultPhase(projectId: number): number | null {
	const r = (db.prepare("SELECT id FROM project_items WHERE project_id = ? AND kind = 'phase' AND done = 0 ORDER BY position, id LIMIT 1").get(projectId) ??
		db.prepare("SELECT id FROM project_items WHERE project_id = ? AND kind = 'phase' ORDER BY position DESC, id DESC LIMIT 1").get(projectId)) as { id: number } | undefined;
	return r?.id ?? null;
}

/**
 * Una fase con pasos está completada cuando lo están todos: al completarse queda en el diario
 * («✓ Fase completada») y si vuelve a quedar algo pendiente, se quita ese apunte.
 */
function syncPhase(phaseId: number | null) {
	if (!phaseId) return;
	const ph = getItem(phaseId);
	if (!ph || ph.kind !== 'phase') return;
	const c = db.prepare("SELECT COUNT(*) AS t, SUM(done = 1) AS d FROM project_items WHERE kind = 'step' AND phase_id = ?").get(phaseId) as { t: number; d: number | null };
	if (!c.t) return;
	const done = (c.d ?? 0) === c.t;
	if (done === ph.done) return;
	setPhaseDone(ph, done);
}

function setPhaseDone(ph: ProjectItem, done: boolean) {
	const now = Date.now();
	db.prepare('UPDATE project_items SET done = ?, done_at = ? WHERE id = ?').run(done ? 1 : 0, done ? now : null, ph.id);
	if (done) db.prepare('INSERT INTO project_items (project_id, kind, text, done, position, created_at, from_step) VALUES (?,?,?,?,?,?,?)').run(ph.project_id, 'log', `✓ Fase completada: ${ph.text}`, 0, 0, now, ph.id);
	else db.prepare("DELETE FROM project_items WHERE kind = 'log' AND from_step = ?").run(ph.id);
}

export const getItem = (id: number) => {
	const r = db.prepare('SELECT * FROM project_items WHERE id = ?').get(id) as ItemRow | undefined;
	return r ? toItem(r) : null;
};

export function addItem(projectId: number, kind: ItemKind, text: string, due?: string | null, phaseId?: number | null): ProjectItem {
	const pj = getProject(projectId);
	if (!pj) throw new Error('Ese proyecto ya no existe');
	if (kind !== 'step' && kind !== 'log' && kind !== 'phase') throw new Error('Tipo no válido');
	const t = clean(text, kind === 'log' ? 4000 : kind === 'phase' ? 120 : 300);
	if (!t) throw new Error(kind === 'log' ? 'Escribe qué has avanzado' : kind === 'phase' ? 'Ponle nombre a la fase' : 'Escribe el paso');
	const d = kind === 'log' ? null : normDate(due);
	// La fase del paso: la que digas (de este proyecto) o, si va por fases, la que toca
	let phase: number | null = null;
	if (kind === 'step') {
		if (phaseId) {
			const ph = getItem(Number(phaseId));
			if (!ph || ph.kind !== 'phase' || ph.project_id !== projectId) throw new Error('Esa fase no es de este proyecto');
			phase = ph.id;
		} else if (pj.mode === 'phases') phase = defaultPhase(projectId);
	}
	const now = Date.now();
	const last = db.prepare('SELECT MAX(position) AS p FROM project_items WHERE project_id = ? AND kind = ?').get(projectId, kind) as { p: number | null };
	const r = db
		.prepare('INSERT INTO project_items (project_id, kind, text, done, position, created_at, due, phase_id) VALUES (?,?,?,?,?,?,?,?)')
		.run(projectId, kind, t, 0, kind === 'log' ? 0 : (last.p ?? 0) + 1, now, d, phase);
	// Un paso nuevo en una fase completada la reabre
	if (phase) syncPhase(phase);
	touch(projectId);
	return getItem(Number(r.lastInsertRowid))!;
}

export function updateItem(
	id: number,
	input: { text?: string; done?: boolean; position?: number; due?: string | null; created_at?: number; phase_id?: number | null }
): ProjectItem {
	const it = getItem(id);
	if (!it) throw new Error('Eso ya no existe');
	// Una fase con pasos se completa sola al marcarlos; sin pasos, a mano
	if (it.kind === 'phase' && input.done !== undefined && input.done !== it.done) {
		const c = db.prepare("SELECT COUNT(*) AS t FROM project_items WHERE kind = 'step' AND phase_id = ?").get(id) as { t: number };
		if (c.t) throw new Error('Esta fase se completa sola al marcar todos sus pasos');
		setPhaseDone(it, input.done);
		input = { ...input, done: undefined };
	}
	if (input.phase_id !== undefined && it.kind === 'step' && input.phase_id !== it.phase_id) {
		if (input.phase_id !== null) {
			const ph = getItem(Number(input.phase_id));
			if (!ph || ph.kind !== 'phase' || ph.project_id !== it.project_id) throw new Error('Esa fase no es de este proyecto');
		}
		db.prepare('UPDATE project_items SET phase_id = ? WHERE id = ?').run(input.phase_id, id);
		syncPhase(it.phase_id);
		syncPhase(input.phase_id);
	}
	if (input.text !== undefined) {
		const t = clean(input.text, it.kind === 'log' ? 4000 : it.kind === 'phase' ? 120 : 300);
		if (!t) throw new Error('No puede quedar vacío');
		db.prepare('UPDATE project_items SET text = ? WHERE id = ?').run(t, id);
		// Los avisos del paso que decían lo mismo que el paso, se cambian con él
		db.prepare("UPDATE project_reminders SET text = ? WHERE item_id = ? AND status = 'pending' AND text = ?").run(t, id, it.text);
	}
	if (input.done !== undefined && input.done !== it.done) {
		const now = Date.now();
		db.prepare('UPDATE project_items SET done = ?, done_at = ? WHERE id = ?').run(input.done ? 1 : 0, input.done ? now : null, id);
		if (it.kind === 'step') {
			// Al marcar un paso, queda en el diario; si lo desmarcas, se quita ese apunte
			if (input.done) {
				// Un paso hecho ya no necesita aviso
				db.prepare("UPDATE project_reminders SET status = 'cancelled' WHERE item_id = ? AND status = 'pending'").run(id);
				const text = (input.text !== undefined ? clean(input.text, 300) : '') || getItem(id)!.text;
				db.prepare('INSERT INTO project_items (project_id, kind, text, done, position, created_at, from_step) VALUES (?,?,?,?,?,?,?)').run(
					it.project_id,
					'log',
					`✓ Paso hecho: ${text}`,
					0,
					0,
					now,
					id
				);
			} else db.prepare("DELETE FROM project_items WHERE kind = 'log' AND from_step = ?").run(id);
			// Y su fase se completa (o se reabre) con él
			syncPhase(getItem(id)!.phase_id);
		}
	}
	if (input.due !== undefined && (it.kind === 'step' || it.kind === 'phase')) db.prepare('UPDATE project_items SET due = ? WHERE id = ?').run(normDate(input.due), id);
	if (input.position !== undefined && Number.isFinite(input.position)) db.prepare('UPDATE project_items SET position = ? WHERE id = ?').run(input.position, id);
	// Fecha y hora de un apunte del diario (lo que ya hiciste: no puede ir al futuro)
	if (input.created_at !== undefined) {
		if (it.kind !== 'log') throw new Error('Solo se cambia la fecha de los apuntes del diario');
		const at = Math.round(input.created_at);
		if (!Number.isFinite(at) || at < Date.UTC(2000, 0, 1)) throw new Error('Fecha no válida');
		if (at > Date.now() + 60_000) throw new Error('El diario es de lo que ya has hecho: la fecha no puede ser futura');
		db.prepare('UPDATE project_items SET created_at = ? WHERE id = ?').run(at, id);
	}
	touch(it.project_id);
	return getItem(id)!;
}

export function deleteItem(id: number): ProjectItem | null {
	const it = getItem(id);
	if (!it) return null;
	if (it.kind === 'phase') {
		// Sus pasos no se borran: pasan a la fase anterior (o a la siguiente, si era la primera)
		const moved = (db.prepare("SELECT id FROM project_items WHERE kind = 'step' AND phase_id = ?").all(id) as { id: number }[]).map((r) => r.id);
		const others = listItems(it.project_id).phases.filter((p) => p.id !== id);
		const target = [...others].reverse().find((p) => p.position < it.position) ?? others[0] ?? null;
		db.prepare("UPDATE project_items SET phase_id = ? WHERE kind = 'step' AND phase_id = ?").run(target?.id ?? null, id);
		db.prepare("DELETE FROM project_items WHERE kind = 'log' AND from_step = ?").run(id);
		db.prepare('DELETE FROM project_items WHERE id = ?').run(id);
		if (target) syncPhase(target.id);
		touch(it.project_id);
		return { ...it, moved };
	}
	const phase = it.phase_id;
	db.prepare('DELETE FROM project_items WHERE id = ?').run(id);
	db.prepare("DELETE FROM project_reminders WHERE item_id = ? AND status = 'pending'").run(id);
	syncPhase(phase);
	return it;
}

export function restoreItem(it: ProjectItem) {
	db.prepare('INSERT OR REPLACE INTO project_items (id, project_id, kind, text, done, position, created_at, done_at, due, phase_id) VALUES (?,?,?,?,?,?,?,?,?,?)').run(
		it.id,
		it.project_id,
		it.kind,
		it.text,
		it.done ? 1 : 0,
		it.position,
		it.created_at,
		it.done_at,
		it.due ?? null,
		it.phase_id ?? null
	);
	// Una fase que vuelve: sus pasos vuelven con ella
	if (it.kind === 'phase' && Array.isArray(it.moved) && it.moved.length) {
		const set = db.prepare("UPDATE project_items SET phase_id = ? WHERE id = ? AND kind = 'step' AND project_id = ?");
		for (const s of it.moved) set.run(it.id, Number(s), it.project_id);
		for (const p of listItems(it.project_id).phases) syncPhase(p.id);
	}
	if (it.kind === 'step') syncPhase(it.phase_id);
}

// ---- Avisos del proyecto ------------------------------------------------------------

export type ProjectReminder = {
	id: number;
	project_id: number;
	at: number;
	text: string;
	/** En vez de un mensaje, te llama Claude */
	call: boolean;
	/** Paso al que va atado el aviso (null = del proyecto en general) */
	item_id: number | null;
	status: 'pending' | 'sent' | 'failed' | 'cancelled';
	created_at: number;
	sent_at: number | null;
};
type ReminderRow = Omit<ProjectReminder, 'call'> & { call: number };
const toReminder = (r: ReminderRow): ProjectReminder => ({ ...r, call: r.call === 1 });

/** Pendientes (del más cercano al más lejano) y los últimos enviados. */
export function listReminders(projectId: number): ProjectReminder[] {
	return (
		db
			.prepare(
				`SELECT * FROM project_reminders WHERE project_id = ? AND (status = 'pending' OR sent_at > ?)
				 ORDER BY status = 'pending' DESC, CASE WHEN status = 'pending' THEN at END ASC, at DESC LIMIT 30`
			)
			.all(projectId, Date.now() - 14 * 86_400_000) as ReminderRow[]
	).map(toReminder);
}

export const getReminder = (id: number) => {
	const r = db.prepare('SELECT * FROM project_reminders WHERE id = ?').get(id) as ReminderRow | undefined;
	return r ? toReminder(r) : null;
};

export function addReminder(projectId: number, input: { at: number; text?: string | null; call?: boolean; item_id?: number | null }): ProjectReminder {
	const p = getProject(projectId);
	if (!p) throw new Error('Ese proyecto ya no existe');
	const step = input.item_id ? getItem(Number(input.item_id)) : null;
	if (input.item_id && (!step || step.project_id !== projectId || step.kind !== 'step')) throw new Error('Ese paso no es de este proyecto');
	if (step?.done) throw new Error('Ese paso ya está hecho');
	const at = Number(input.at);
	if (!Number.isFinite(at)) throw new Error('Pon cuándo quieres el aviso');
	if (at < Date.now() - 60_000) throw new Error('Esa hora ya ha pasado');
	if (at > Date.now() + 400 * 86_400_000) throw new Error('Eso está demasiado lejos');
	const text = clean(input.text, 300) ?? (step ? step.text : `Sigue con ${p.title}`);
	const pending = db.prepare("SELECT COUNT(*) AS n FROM project_reminders WHERE project_id = ? AND status = 'pending'").get(projectId) as { n: number };
	if (pending.n >= 50) throw new Error('Ya tiene demasiados avisos pendientes');
	const r = db
		.prepare('INSERT INTO project_reminders (project_id, at, text, call, status, created_at, item_id) VALUES (?,?,?,?,?,?,?)')
		.run(projectId, Math.round(at), text, input.call ? 1 : 0, 'pending', Date.now(), step?.id ?? null);
	touch(projectId);
	return getReminder(Number(r.lastInsertRowid))!;
}

export function deleteReminder(id: number): ProjectReminder | null {
	const r = getReminder(id);
	if (!r) return null;
	db.prepare('DELETE FROM project_reminders WHERE id = ?').run(id);
	return r;
}

export function restoreReminder(r: ProjectReminder) {
	db.prepare('INSERT OR REPLACE INTO project_reminders (id, project_id, at, text, call, status, created_at, sent_at, item_id) VALUES (?,?,?,?,?,?,?,?,?)').run(
		r.id,
		r.project_id,
		r.at,
		r.text,
		r.call ? 1 : 0,
		r.status,
		r.created_at,
		r.sent_at,
		r.item_id ?? null
	);
}

/** Los que tocan ya (para el planificador). */
export function dueReminders(now = Date.now()): ProjectReminder[] {
	return (db.prepare("SELECT * FROM project_reminders WHERE status = 'pending' AND at <= ? ORDER BY at LIMIT 20").all(now) as ReminderRow[]).map(toReminder);
}

export function markReminder(id: number, status: 'sent' | 'failed') {
	db.prepare('UPDATE project_reminders SET status = ?, sent_at = ? WHERE id = ?').run(status, Date.now(), id);
}

/** Pasos pendientes con fecha y entregas de proyectos sin terminar entre dos días (incluidos). */
export function projectDeadlines(
	from: string,
	to: string
): { project_id: number; item_id: number | null; project: string; area: ProjectArea; date: string; text: string; kind: 'step' | 'project' }[] {
	const steps = db
		.prepare(
			`SELECT p.id AS project_id, i.id AS item_id, p.title AS project, p.area, i.due AS date, i.text, 'step' AS kind
			 FROM project_items i JOIN projects p ON p.id = i.project_id
			 WHERE i.kind = 'step' AND i.done = 0 AND i.due BETWEEN ? AND ? AND p.status != 'done'`
		)
		.all(from, to) as ReturnType<typeof projectDeadlines>;
	// Las fechas límite de las fases (de los proyectos que van por fases)
	const phases = db
		.prepare(
			`SELECT p.id AS project_id, i.id AS item_id, p.title AS project, p.area, i.due AS date, 'Fase: ' || i.text AS text, 'step' AS kind
			 FROM project_items i JOIN projects p ON p.id = i.project_id
			 WHERE i.kind = 'phase' AND i.done = 0 AND p.mode = 'phases' AND i.due BETWEEN ? AND ? AND p.status != 'done'`
		)
		.all(from, to) as ReturnType<typeof projectDeadlines>;
	const projects = db
		.prepare(
			`SELECT id AS project_id, NULL AS item_id, title AS project, area, due_date AS date, 'Entrega' AS text, 'project' AS kind
			 FROM projects WHERE due_date BETWEEN ? AND ? AND status != 'done'`
		)
		.all(from, to) as ReturnType<typeof projectDeadlines>;
	return [...steps, ...phases, ...projects].sort((a, b) => a.date.localeCompare(b.date));
}
