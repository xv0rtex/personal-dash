// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Formatos compartidos (navegador y servidor).
const GB = 1024 ** 3;

/** 41,2 GB · 512 MB · 1,8 TB */
export function bytes(n: number, digits = 1): string {
	if (!n) return '0 GB';
	if (n >= 1024 * GB) return `${(n / 1024 / GB).toFixed(digits).replace('.', ',')} TB`;
	if (n >= GB) return `${(n / GB).toFixed(n >= 100 * GB ? 0 : digits).replace('.', ',')} GB`;
	return `${Math.round(n / 1024 ** 2)} MB`;
}

/** "41,2 / 64 GB" con la misma unidad */
export function bytesOf(used: number, total: number): string {
	if (total >= 1024 * GB) return `${(used / 1024 / GB).toFixed(1).replace('.', ',')} / ${(total / 1024 / GB).toFixed(1).replace('.', ',')} TB`;
	if (total >= GB) return `${(used / GB).toFixed(1).replace('.', ',')} / ${Math.round(total / GB)} GB`;
	return `${Math.round(used / 1024 ** 2)} / ${Math.round(total / 1024 ** 2)} MB`;
}

/** 12 d · 5 h · 20 min */
export function uptime(s: number): string {
	if (!s) return '—';
	if (s >= 86400) return `${Math.floor(s / 86400)} d`;
	if (s >= 3600) return `${Math.floor(s / 3600)} h`;
	return `${Math.max(1, Math.floor(s / 60))} min`;
}

/** 1.234,56 € (sin decimales si no hacen falta y compact=true: 1.235 €) */
export function money(n: number, currency = 'EUR', compact = false): string {
	try {
		return new Intl.NumberFormat('es-ES', {
			style: 'currency',
			currency,
			minimumFractionDigits: compact ? 0 : 2,
			maximumFractionDigits: compact ? 0 : 2
		}).format(n);
	} catch {
		return `${n.toFixed(compact ? 0 : 2).replace('.', ',')} ${currency}`;
	}
}

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
/** "2026-11" → "noviembre de 2026" (short: "nov") */
export function monthLabel(ym: string, short = false): string {
	const [y, m] = ym.split('-').map(Number);
	const name = MONTHS[m - 1] ?? ym;
	return short ? name.slice(0, 3) : `${name} de ${y}`;
}
