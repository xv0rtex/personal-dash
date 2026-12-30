// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Lo de la bandeja de avisos que comparten el servidor y el navegador: tipos de aviso, cómo se
// agrupan y hasta cuándo se puede posponer cada uno (con pruebas en notices.test.ts).
import { addDays, hhmmToMinutes, localParts, localToDate } from './time.ts';

export const KINDS = {
	recordatorio: { label: 'Recordatorios', icon: 'bell' },
	habito: { label: 'Hábitos', icon: 'habit' },
	foco: { label: 'Foco', icon: 'clock' },
	salida: { label: 'Cuándo salir', icon: 'car' },
	entrega: { label: 'Entregas y exámenes', icon: 'calendar' },
	proyecto: { label: 'Proyectos', icon: 'folder' },
	tars: { label: 'TARS', icon: 'sparkle' },
	repaso: { label: 'Repaso semanal', icon: 'list' },
	correo: { label: 'Correo', icon: 'inbox' },
	servicio: { label: 'Servicios', icon: 'globe' },
	servidor: { label: 'Servidores', icon: 'server' },
	temperatura: { label: 'Temperaturas', icon: 'sun' },
	disco: { label: 'Discos', icon: 'server' },
	taller: { label: 'Taller', icon: 'terminal' },
	llamada: { label: 'Llamadas', icon: 'phone' },
	cerebro: { label: 'Cerebro', icon: 'sparkle' },
	/** Entradas, passkeys y permisos: no se pueden silenciar */
	seguridad: { label: 'Seguridad', icon: 'lock' },
	otro: { label: 'Otros', icon: 'bell' }
} as const;
export type NoticeKind = keyof typeof KINDS;
export const isKind = (v: unknown): v is NoticeKind => typeof v === 'string' && Object.hasOwn(KINDS, v);
export const canMute = (k: NoticeKind) => k !== 'seguridad' && k !== 'otro';

export type SnoozeOp = 'hora' | 'noche' | 'manana';
export type SnoozeOption = { op: SnoozeOp; at: number };
export const NIGHT = '21:00';

/** Para cuándo se puede dejar. «Esta noche» desaparece cuando ya casi lo es. */
export function snoozeOptions(kind: NoticeKind, now: number, morning = '09:00'): SnoozeOption[] {
	// Salir a las 8:10 o el final de un foco no se pueden dejar para luego
	if (kind === 'salida' || kind === 'foco') return [];
	const p = localParts(new Date(now));
	const min = p.hour * 60 + p.minute;
	const hour = now + 3_600_000;
	const out: SnoozeOption[] = [];
	// Un hábito es de ese día: ni mañana ni pasada la medianoche
	if (kind !== 'habito' || localParts(new Date(hour)).date === p.date) out.push({ op: 'hora', at: hour });
	if (min < hhmmToMinutes(NIGHT) - 60) out.push({ op: 'noche', at: localToDate(p.date, NIGHT).getTime() });
	// De madrugada, «mañana» es cuando te levantes
	if (kind !== 'habito') out.push({ op: 'manana', at: localToDate(p.hour < 5 ? p.date : addDays(p.date, 1), morning).getTime() });
	return out;
}

/** Junta lo repetido. Vienen de más nuevo a más viejo; lo no leído va en un grupo y lo leído, en uno por día. */
export function groupNotices<T extends { key: string; unread: boolean; at: number }>(list: T[]): { last: T; older: T[] }[] {
	const groups = new Map<string, { last: T; older: T[] }>();
	for (const n of list) {
		const k = n.unread ? `u|${n.key}` : `${localParts(new Date(n.at)).date}|${n.key}`;
		const g = groups.get(k);
		if (g) g.older.push(n);
		else groups.set(k, { last: n, older: [] });
	}
	return [...groups.values()];
}
