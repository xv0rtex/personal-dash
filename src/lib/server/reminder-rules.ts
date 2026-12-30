// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Reglas de los recordatorios que no tocan la base de datos (se prueban en reminder-rules.test.ts).
import { localParts } from '#lib/time.ts';

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * Una fecha de aviso como se guarda: YYYY-MM-DD o YYYY-MM-DDTHH:MM, en hora local. Admite segundos y
 * zona horaria (así las da Home Assistant). null si no es una fecha.
 */
export function normDue(due: unknown): string | null {
	if (typeof due !== 'string') return null;
	const m = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2})(?::\d{2}(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/i.exec(due.trim());
	if (!m) return null;
	const [, date, time, zone] = m;
	const day = new Date(`${date}T12:00:00Z`);
	if (Number.isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== date) return null;
	if (!time) return date;
	if (time > '23:59' || time.slice(3) > '59') return null;
	if (!zone) return `${date}T${time}`;
	const at = new Date(`${date}T${time}:00${zone}`);
	if (Number.isNaN(at.getTime())) return null;
	const p = localParts(at);
	return `${p.date}T${pad(p.hour)}:${pad(p.minute)}`;
}

/** Identificador de una lista nueva: «Cosas de casa» → todo.cosas_de_casa (con número si ya existe) */
export function listId(name: string, taken: string[]): string {
	const slug =
		name
			.normalize('NFD')
			.replace(/[\u0300-\u036f]/g, '')
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, '_')
			.replace(/^_+|_+$/g, '')
			.slice(0, 40) || 'lista';
	let id = `todo.${slug}`;
	for (let n = 2; taken.includes(id); n++) id = `todo.${slug}_${n}`;
	return id;
}
