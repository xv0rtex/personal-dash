// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Cómo se enseña el valor de un hábito de un día («7 h 41 min», «3.961 pasos», «hecho»).
import { formatDuration } from '#lib/time.ts';

type H = { kind: 'bool' | 'count' | 'time'; goal: number | null; unit: string | null };

export function fmtHabitValue(h: H, v: number | null | undefined): string {
	if (v === null || v === undefined || v <= 0) return h.kind === 'bool' ? 'sin hacer' : 'sin datos';
	if (h.kind === 'bool') return 'hecho';
	if (h.kind === 'time') return formatDuration(Math.round(v));
	const n = Math.round(v * 100) / 100;
	return `${n.toLocaleString('es-ES')}${h.unit ? ` ${h.unit}` : ''}`;
}

/** «7 h 41 min de 7 h 30 min» o «3.961 de 8.000 pasos» */
export function fmtHabitProgress(h: H, v: number | null | undefined): string {
	if (h.kind === 'bool' || !h.goal) return fmtHabitValue(h, v);
	if (v === null || v === undefined || v <= 0) return 'sin datos';
	if (h.kind === 'time') return `${formatDuration(Math.round(v))} de ${formatDuration(h.goal)}`;
	return `${Math.round(v).toLocaleString('es-ES')} de ${h.goal.toLocaleString('es-ES')}${h.unit ? ` ${h.unit}` : ''}`;
}
