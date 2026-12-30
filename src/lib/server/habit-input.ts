// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error } from '@sveltejs/kit';
import { isHHMM, str } from './http';
import { hhmmToMinutes } from '#lib/time.ts';
import type { HabitInput } from './habits';

export function parseHabit(b: Record<string, unknown>): HabitInput {
	const name = str(b.name, 60);
	if (!name) error(400, 'El hábito necesita nombre');
	const kind = ['bool', 'count', 'time'].includes(b.kind as string) ? (b.kind as HabitInput['kind']) : 'bool';
	const goal = kind === 'bool' ? null : Number(b.goal);
	if (kind !== 'bool' && !(goal! > 0)) error(400, 'Indica un objetivo mayor que 0');
	const weekly = b.weekly === null || b.weekly === undefined || b.weekly === '' ? null : Math.round(Number(b.weekly));
	// Los opcionales (2) solo tienen sentido con meta semanal
	const days = typeof b.days === 'string' && /^[012]{7}$/.test(b.days) ? (weekly === null ? b.days.replaceAll('2', '0') : b.days) : '';
	if (!days.includes('1')) error(400, days.includes('2') ? 'Deja al menos un día que no sea opcional' : 'Elige al menos un día');
	const source = ['manual', 'webhook', 'opengym', 'ha', 'health'].includes(b.source as string) ? (b.source as HabitInput['source']) : 'manual';
	const source_ref = source === 'ha' || source === 'health' ? str(b.source_ref, 120) : source === 'opengym' && (b.source_ref === 'strength' || b.source_ref === 'cardio') ? b.source_ref : null;
	if (source === 'ha' && !/^[a-z_]+\.[a-z0-9_]+$/.test(source_ref ?? '')) error(400, 'Entidad de HA no válida (p. ej. sensor.horas_sueno)');
	if (source === 'health') {
		if (source_ref === 'steps' && kind !== 'count') error(400, 'Los pasos van en un hábito de tipo Cantidad');
		if (source_ref === 'sleep' && kind !== 'time') error(400, 'El sueño va en un hábito de tipo Tiempo');
		if (source_ref !== 'steps' && source_ref !== 'sleep') error(400, 'Elige qué dato de Salud: pasos o sueño');
	}
	// Veces por semana: no más que los días en que puedes. Todos los días ya es un hábito diario
	const can = [...days].filter((d) => d !== '0').length;
	if (weekly !== null && !(weekly >= 1 && weekly <= 7)) error(400, 'Pon cuántas veces por semana, de 1 a 7');
	if (weekly !== null && weekly > can) error(400, `Quieres ${weekly} veces por semana, pero solo has marcado ${can} ${can === 1 ? 'día' : 'días'}`);
	const min = b.min_goal === null || b.min_goal === undefined || b.min_goal === '' ? null : Number(b.min_goal);
	if (min !== null && !(min > 0)) error(400, 'La versión mínima tiene que ser mayor que 0');
	if (min !== null && goal !== null && min >= goal) error(400, 'La versión mínima tiene que ser menor que el objetivo');
	const session_min = Math.round(Number(b.session_min ?? 60));
	const slot_from = isHHMM(b.slot_from) ? b.slot_from : '08:00';
	const slot_to = isHHMM(b.slot_to) ? b.slot_to : '21:30';
	const plan = b.plan === true && weekly !== null;
	if (plan && !(session_min >= 10 && session_min <= 240)) error(400, 'Cada sesión, de 10 a 240 minutos');
	if (plan && hhmmToMinutes(slot_to) - hhmmToMinutes(slot_from) < session_min) error(400, 'Entre esas horas no cabe una sesión');
	return {
		weekly,
		min_goal: min,
		plan,
		session_min: session_min >= 10 && session_min <= 240 ? session_min : 60,
		slot_from,
		slot_to,
		early: plan && b.early === true,
		name,
		kind,
		goal,
		unit: kind === 'time' ? 'min' : kind === 'count' ? str(b.unit, 20) || null : null,
		days,
		reminder_time: isHHMM(b.reminder_time) ? b.reminder_time : null,
		source,
		source_ref
	};
}
