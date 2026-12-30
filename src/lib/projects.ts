// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Constantes de proyectos compartidas entre servidor y navegador.
export const STATUSES = ['idea', 'progress', 'waiting', 'done'] as const;
export type ProjectStatus = (typeof STATUSES)[number];
export const STATUS_LABEL: Record<ProjectStatus, string> = {
	idea: 'Por empezar',
	progress: 'En progreso',
	waiting: 'Esperando',
	done: 'Completado'
};
export const STATUS_HINT: Record<ProjectStatus, string> = {
	idea: 'Ideas apuntadas para cuando tengas un rato',
	progress: 'Con lo que estás ahora',
	waiting: 'Parados por algo: piezas, otra persona, tiempo…',
	done: 'Terminados'
};

export const AREAS = ['personal', 'uni', 'trabajo'] as const;
export type ProjectArea = (typeof AREAS)[number];
export const AREA_LABEL: Record<ProjectArea, string> = { personal: 'Personal', uni: 'Uni', trabajo: 'Trabajo' };

/** «2026-10-20» → días desde hoy (0 = hoy, negativo = pasado). */
export function daysUntil(date: string, now = new Date()): number {
	const [y, m, d] = date.split('-').map(Number);
	const target = Date.UTC(y, m - 1, d);
	const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
	return Math.round((target - today) / 86_400_000);
}

/** Texto corto para una fecha de entrega: «hoy», «mañana», «en 3 días», «lun 20 oct», «hace 2 días». */
export function dueLabel(date: string, now = new Date()): string {
	const n = daysUntil(date, now);
	if (n === 0) return 'hoy';
	if (n === 1) return 'mañana';
	if (n === -1) return 'ayer';
	if (n < 0) return `hace ${-n} días`;
	if (n < 7) return `en ${n} días`;
	const [y, m, d] = date.split('-').map(Number);
	return new Date(y, m - 1, d).toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' });
}

/** Cuánto queda de verdad para una entrega: pasos pendientes y si el ritmo llega. */
export type DueLoad = {
	total: number;
	pending: number;
	/** none: sin pasos apuntados · done: todo hecho · ok: al día · behind: vas tarde */
	state: 'none' | 'done' | 'ok' | 'behind';
	/** «quedan 4 de 7 pasos» */
	label: string;
	/** «1 paso cada 2 días», «2 pasos al día» (lo que hay que hacer para llegar) */
	pace: string | null;
};

export function dueLoad(p: { steps_total: number; steps_done: number; started_at: number | null; created_at: number }, date: string, now = new Date()): DueLoad {
	const total = p.steps_total;
	const pending = Math.max(0, total - p.steps_done);
	if (!total) return { total, pending, state: 'none', label: 'sin pasos apuntados', pace: null };
	if (!pending) return { total, pending, state: 'done', label: 'todos los pasos hechos', pace: null };
	const left = daysUntil(date, now);
	const label = `${pending === 1 ? 'queda 1 paso' : `quedan ${pending} pasos`} de ${total}`;
	let pace: string | null = null;
	if (left <= 0) pace = left === 0 ? 'todo para hoy' : null;
	else if (pending >= left) {
		const n = Math.ceil(pending / left);
		pace = n === 1 ? '1 paso al día' : `${n} pasos al día`;
	} else {
		const every = Math.floor(left / pending);
		pace = every <= 1 ? '1 paso al día' : `1 paso cada ${every} días`;
	}
	// ¿Vas tarde? Lo hecho frente al tiempo gastado desde que empezaste (con algo de margen)
	const [y, m, d] = date.split('-').map(Number);
	const end = new Date(y, m - 1, d, 23, 59).getTime();
	const start = Math.min(p.started_at ?? p.created_at, end - 86_400_000);
	const spent = Math.min(1, Math.max(0, (now.getTime() - start) / (end - start)));
	const doneFrac = p.steps_done / total;
	const behind = left < 0 || (spent > 0.25 && doneFrac < spent - 0.15) || (left <= 2 && pending > 2 * Math.max(left, 1));
	return { total, pending, state: behind ? 'behind' : 'ok', label, pace };
}

export const SIZES = ['s', 'm', 'l'] as const;

/** Simple: una lista de pasos. Por fases: los pasos van agrupados en fases que se completan en orden. */
export const MODES = ['simple', 'phases'] as const;
export type ProjectMode = (typeof MODES)[number];
export const MODE_LABEL: Record<ProjectMode, string> = { simple: 'Simple', phases: 'Por fases' };
export type ProjectSize = (typeof SIZES)[number];
export const SIZE_LABEL: Record<ProjectSize, string> = { s: 'Una tarde', m: 'Un finde', l: 'Largo' };

/** Las áreas que se ven: Uni y la del trabajo solo si están encendidas en Ajustes › Funciones */
export const areasFor = (f: { uni?: boolean; trabajo?: boolean } | undefined): ProjectArea[] =>
	AREAS.filter((a) => a === 'personal' || (a === 'uni' ? f?.uni !== false : f?.trabajo !== false));
