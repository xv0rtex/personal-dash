// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Fechas y horas escritas a mano: siempre dd/mm/aaaa y 24 h, sin depender del idioma del
// navegador (los <input type="date|time"> nativos salen en mm/dd/yyyy y AM/PM si el
// sistema está en inglés). Por dentro se sigue guardando aaaa-mm-dd y HH:MM.

const isDigit = (c: string) => c >= '0' && c <= '9';

/** aaaa-mm-dd → dd/mm/aaaa ('' si no es una fecha) */
export function isoToDmy(iso: string | null | undefined): string {
	const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso ?? '');
	return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
}

/**
 * Va poniendo las barras mientras escribes: «1» «16» «16/1» «16/10/2026». Un día que empieza
 * por 4-9 o un mes por 2-9 se completan con un 0 («5» → «05/»). Al borrar no se añaden barras.
 */
export function maskDate(raw: string, deleting = false): string {
	const iso = /^\s*(\d{4})-(\d{1,2})-(\d{1,2})\s*$/.exec(raw);
	if (iso) return `${iso[3].padStart(2, '0')}/${iso[2].padStart(2, '0')}/${iso[1]}`;
	const LENS = [2, 2, 4];
	const segs: string[] = [];
	let buf = '';
	for (const c of raw) {
		const i = segs.length;
		if (isDigit(c)) {
			if (i === 2 && buf.length === 4) break;
			buf += c;
			if (i < 2 && buf.length === 1 && c > (i === 0 ? '3' : '1')) buf = '0' + c;
			if (i < 2 && buf.length === LENS[i] && !deleting) {
				segs.push(buf);
				buf = '';
			}
		} else if (buf && i < 2) {
			// Separador escrito a mano: «1/» → «01/»
			segs.push(buf.padStart(2, '0'));
			buf = '';
		}
	}
	if (deleting && !buf && segs.length) return segs.join('/');
	return segs.length ? `${segs.join('/')}/${buf}` : buf;
}

/** dd/mm/aaaa (o dd/mm/aa) → aaaa-mm-dd, o null si no es una fecha que exista */
export function parseDate(text: string): string | null {
	const m = /^\s*(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})\s*$/.exec(text);
	if (!m) return null;
	const d = +m[1];
	const mo = +m[2];
	const y = m[3].length === 2 ? 2000 + +m[3] : +m[3];
	if (y < 1900 || y > 2199 || mo < 1 || mo > 12 || d < 1) return null;
	const date = new Date(Date.UTC(y, mo - 1, d));
	if (date.getUTCDate() !== d || date.getUTCMonth() !== mo - 1) return null;
	return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** Suma días a una fecha aaaa-mm-dd */
export function shiftIso(iso: string, days: number): string {
	const [y, m, d] = iso.split('-').map(Number);
	const t = new Date(Date.UTC(y, m - 1, d + days));
	return t.toISOString().slice(0, 10);
}

/**
 * Pone los dos puntos mientras escribes: «9» → «09:», «173» → «17:3». Una hora que empieza por
 * 3-9 se completa con un 0, y no deja escribir horas o minutos imposibles (25, 61…).
 */
export function maskTime(raw: string, deleting = false): string {
	const segs: string[] = [];
	let buf = '';
	for (const c of raw) {
		const i = segs.length;
		if (isDigit(c)) {
			if (i === 1 && buf.length === 2) break;
			if (i === 0 && buf === '2' && c > '3') continue;
			if (i === 1 && !buf && c > '5') continue;
			buf += c;
			if (i === 0 && buf.length === 1 && c > '2') buf = '0' + c;
			if (i === 0 && buf.length === 2 && !deleting) {
				segs.push(buf);
				buf = '';
			}
		} else if (buf && i === 0) {
			segs.push(buf.padStart(2, '0'));
			buf = '';
		}
	}
	if (deleting && !buf && segs.length) return segs[0];
	return segs.length ? `${segs[0]}:${buf}` : buf;
}

/** «9», «09», «9:30», «930», «1730», «17:30», «17:», «17h» → HH:MM, o null si no vale */
export function parseTime(text: string): string | null {
	const t = text.trim().replace(/h$/i, '');
	let h: number;
	let m: number;
	let match = /^(\d{1,2})(?:[:.h](\d{2})?)?$/i.exec(t);
	if (match) {
		h = +match[1];
		m = match[2] ? +match[2] : 0;
	} else if ((match = /^(\d{1,2})(\d{2})$/.exec(t))) {
		h = +match[1];
		m = +match[2];
	} else return null;
	if (h > 23 || m > 59) return null;
	return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/** Suma minutos a HH:MM, dando la vuelta a medianoche */
export function shiftTime(hhmm: string, minutes: number): string {
	const [h, m] = hhmm.split(':').map(Number);
	const t = (((h * 60 + m + minutes) % 1440) + 1440) % 1440;
	return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
}
