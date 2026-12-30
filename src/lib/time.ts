// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Utilidades de fecha compartidas (servidor y navegador). Todo en Europe/Madrid.
export const TZ = 'Europe/Madrid';

const partsFmt = new Intl.DateTimeFormat('en-CA', {
	timeZone: TZ,
	year: 'numeric',
	month: '2-digit',
	day: '2-digit',
	hour: '2-digit',
	minute: '2-digit',
	hourCycle: 'h23',
	weekday: 'short'
});

const WD = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** Fecha y hora local de Madrid desglosada. weekday: 0 = lunes. */
export function localParts(d = new Date()) {
	const p = Object.fromEntries(partsFmt.formatToParts(d).map((x) => [x.type, x.value]));
	return {
		date: `${p.year}-${p.month}-${p.day}`,
		hour: Number(p.hour),
		minute: Number(p.minute),
		weekday: WD.indexOf(p.weekday as string)
	};
}

export const todayISO = () => localParts().date;

/** Suma días a una fecha YYYY-MM-DD. */
export function addDays(iso: string, n: number): string {
	const [y, m, d] = iso.split('-').map(Number);
	const dt = new Date(Date.UTC(y, m - 1, d + n, 12));
	return dt.toISOString().slice(0, 10);
}

/** Día de la semana de una fecha YYYY-MM-DD, 0 = lunes. */
export function weekdayOf(iso: string): number {
	const [y, m, d] = iso.split('-').map(Number);
	return (new Date(Date.UTC(y, m - 1, d, 12)).getUTCDay() + 6) % 7;
}

/** Offset de Madrid (en minutos) para una fecha concreta. */
function tzOffsetMinutes(iso: string, hhmm = '12:00'): number {
	const [y, m, d] = iso.split('-').map(Number);
	const [hh, mm] = hhmm.split(':').map(Number);
	const guess = Date.UTC(y, m - 1, d, hh, mm);
	const p = localParts(new Date(guess));
	const asUtc = Date.UTC(
		Number(p.date.slice(0, 4)),
		Number(p.date.slice(5, 7)) - 1,
		Number(p.date.slice(8, 10)),
		p.hour,
		p.minute
	);
	return (asUtc - guess) / 60000;
}

/** Convierte fecha local + hora local de Madrid a Date. */
export function localToDate(iso: string, hhmm: string): Date {
	const [y, m, d] = iso.split('-').map(Number);
	const [hh, mm] = hhmm.split(':').map(Number);
	const off = tzOffsetMinutes(iso, hhmm);
	return new Date(Date.UTC(y, m - 1, d, hh, mm) - off * 60000);
}

/** Fecha local + hora a ISO con offset, p. ej. 2026-10-08T19:00:00+02:00 */
export function localISO(iso: string, hhmm: string): string {
	const off = tzOffsetMinutes(iso, hhmm);
	const sign = off >= 0 ? '+' : '-';
	const a = Math.abs(off);
	return `${iso}T${hhmm}:00${sign}${String(Math.floor(a / 60)).padStart(2, '0')}:${String(a % 60).padStart(2, '0')}`;
}

export const hhmm = (d: Date) =>
	new Intl.DateTimeFormat('es-ES', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d);

export const minutesToHHMM = (m: number) => {
	const t = ((m % 1440) + 1440) % 1440;
	return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
};

export const hhmmToMinutes = (s: string) => {
	const [h, m] = s.split(':').map(Number);
	return h * 60 + m;
};

export function formatDuration(min: number): string {
	const h = Math.floor(min / 60);
	const m = Math.round(min % 60);
	if (h === 0) return `${m} min`;
	if (m === 0) return `${h} h`;
	return `${h} h ${m} min`;
}

export const DAY_NAMES = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
export const DAY_SHORT = ['lun', 'mar', 'mié', 'jue', 'vie', 'sáb', 'dom'];
export const DAY_LETTER = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];

export function longDate(iso: string): string {
	const [y, m, d] = iso.split('-').map(Number);
	return new Intl.DateTimeFormat('es-ES', {
		timeZone: 'UTC',
		weekday: 'long',
		day: 'numeric',
		month: 'long'
	}).format(new Date(Date.UTC(y, m - 1, d, 12)));
}

export function shortDate(iso: string): string {
	const [y, m, d] = iso.split('-').map(Number);
	return new Intl.DateTimeFormat('es-ES', {
		timeZone: 'UTC',
		weekday: 'short',
		day: 'numeric',
		month: 'short'
	}).format(new Date(Date.UTC(y, m - 1, d, 12)));
}

export function daysBetween(fromIso: string, toIso: string): number {
	const a = Date.UTC(+fromIso.slice(0, 4), +fromIso.slice(5, 7) - 1, +fromIso.slice(8, 10));
	const b = Date.UTC(+toIso.slice(0, 4), +toIso.slice(5, 7) - 1, +toIso.slice(8, 10));
	return Math.round((b - a) / 86400000);
}

export function timeAgo(date: Date | string | number, now = Date.now()): string {
	const t = new Date(date).getTime();
	const diff = Math.max(0, Math.round((now - t) / 60000));
	if (diff < 1) return 'ahora';
	if (diff < 60) return `${diff} min`;
	const h = Math.round(diff / 60);
	if (h < 24) return `${h} h`;
	return `${Math.round(h / 24)} d`;
}
