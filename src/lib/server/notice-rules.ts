// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Reglas de los avisos que no dependen de nada (ni base de datos ni red): por dónde sale cada uno,
// horas de silencio y cuándo se reintenta. Aparte para poder probarlas (notice-rules.test.ts).
import { addDays, hhmmToMinutes, localParts, localToDate } from '#lib/time.ts';

export type Channel = 'app' | 'telegram' | 'ha' | 'speaker';

/**
 * Reparto entre la app y Telegram: todo va a la app (los botones salen al tocar el aviso) y lo crítico,
 * además, a Telegram. Solo si en la lista están los dos (si alguien pide solo Telegram, va por Telegram).
 */
export function route(n: { important?: boolean }, channels: Channel[]): Channel[] {
	if (n.important || !channels.includes('app')) return channels;
	return channels.filter((c) => c !== 'telegram');
}

export type Quiet = { enabled: boolean; from: string; to: string };

/** ¿Es hora de silencio? El tramo puede cruzar la medianoche (23:00–08:00). */
export function inQuiet(q: Quiet, at = new Date()): boolean {
	if (!q.enabled || q.from === q.to) return false;
	const p = localParts(at);
	const m = p.hour * 60 + p.minute;
	const a = hhmmToMinutes(q.from);
	const b = hhmmToMinutes(q.to);
	return a < b ? m >= a && m < b : m >= a || m < b;
}

/** Cuándo acaba el silencio en el que estamos */
export function quietEnd(q: Quiet, at = new Date()): number {
	const today = localParts(at).date;
	const end = localToDate(today, q.to).getTime();
	return end > at.getTime() ? end : localToDate(addDays(today, 1), q.to).getTime();
}

/** ¿Este aviso puede esperar a que acabe el silencio? Lo importante, lo urgente y lo que pusiste tú a una hora, no. */
export const canWait = (n: { important?: boolean; urgent?: boolean; timed?: boolean; hold?: boolean }) => n.hold ?? !(n.important || n.urgent || n.timed);

const RETRY_MIN = [1, 3, 10, 30, 60];

/** Próximo intento tras `attempts` fallos, o null si ya no tiene sentido (caduca antes). */
export function nextRetry(attempts: number, now: number, expiresAt: number): number | null {
	const at = now + RETRY_MIN[Math.min(Math.max(attempts, 1), RETRY_MIN.length) - 1] * 60_000;
	return at < expiresAt ? at : null;
}

/** Por qué no ha aceptado una notificación el servicio de push (Apple, Google…), dicho para entenderlo y arreglarlo */
export function pushReason(status: number | undefined, detail: string): string {
	if (status === 404 || status === 410) return 'Este dispositivo ya no estaba apuntado. Vuelve a activarlo';
	if (/VapidPkHashMismatch/i.test(detail)) return 'Se apuntó con otra clave del servidor. Vuelve a activarlo';
	if (/BadJwtToken/i.test(detail)) return 'Apple no acepta la firma: revisa que ORIGIN en el .env sea la dirección https del dashboard y que el servidor esté en hora';
	if (status === 401 || status === 403) return 'El servicio de notificaciones no acepta la firma del servidor. Vuelve a activarlo';
	if (status === 429) return 'Demasiadas notificaciones seguidas. Espera unos minutos';
	if (status && status >= 500) return 'El servicio de notificaciones está fallando. Prueba dentro de un rato';
	if (status) return `El servicio de notificaciones la ha rechazado (${status})`;
	return 'El servidor no consigue conectar con el servicio de notificaciones (¿cortafuegos o DNS?)';
}
