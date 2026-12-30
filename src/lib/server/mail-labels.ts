// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Etiquetas del correo (importante, categoría, motivo) y reglas por remitente.
// Aquí solo se guarda: quién clasifica está en mail-classify.ts.
import { createHash } from 'node:crypto';
import { db } from './db';
import { decrypt, encrypt } from './secret';

export const CATEGORIES = [
	'personal',
	'uni',
	'trabajo',
	'clientes',
	'facturas',
	'seguridad',
	'tramites',
	'entradas',
	'viajes',
	'compras',
	'envios',
	'notificaciones',
	'boletines',
	'promociones'
] as const;
export type Category = (typeof CATEGORIES)[number];
export const CATEGORY_LABEL: Record<Category, string> = {
	personal: 'Personal',
	uni: 'Uni',
	trabajo: 'Trabajo',
	clientes: 'Clientes',
	facturas: 'Facturas',
	seguridad: 'Seguridad',
	tramites: 'Citas y trámites',
	entradas: 'Entradas y eventos',
	viajes: 'Viajes',
	compras: 'Compras',
	envios: 'Envíos',
	notificaciones: 'Notificaciones',
	boletines: 'Boletines',
	promociones: 'Promociones'
};
export type LabelSource = 'ai' | 'rule' | 'manual';
/** urgent: hoy o en un par de días, o hay riesgo si no actúa · important: pide su atención · normal · low: promociones y ruido */
export const PRIORITIES = ['urgent', 'important', 'normal', 'low'] as const;
export type Priority = (typeof PRIORITIES)[number];
export const PRIORITY_LABEL: Record<Priority, string> = { urgent: 'Urgente', important: 'Importante', normal: 'Normal', low: 'Sin interés' };
export type Label = {
	important: boolean;
	priority: Priority;
	category: Category;
	reason: string;
	action: string | null;
	due: string | null;
	source: LabelSource;
};
const LOW_CATS = new Set(['promociones', 'boletines', 'notificaciones']);
/** Las etiquetas de antes no tenían prioridad: se saca de lo que había */
const priorityOf = (r: { priority?: string | null; important: number; category: string }): Priority =>
	(PRIORITIES as readonly string[]).includes(r.priority ?? '') ? (r.priority as Priority) : r.important ? 'important' : LOW_CATS.has(r.category) ? 'low' : 'normal';

/** Huella estable de un correo (la misma aunque cambie de carpeta) */
export const midOf = (messageId: string | undefined | null, fallback: string) =>
	createHash('sha256')
		.update(messageId?.trim() || fallback)
		.digest('hex')
		.slice(0, 32);

const AAD = 'mail-label';
type Row = { account: number; mid: string; important: number; priority: string | null; category: string; note: string | null; source: string };

function toLabel(r: Row): Label {
	let note: { reason?: string; action?: string | null; due?: string | null } = {};
	try {
		if (r.note) note = JSON.parse(decrypt(r.note, `${AAD}:${r.account}:${r.mid}`));
	} catch {
		/* clave cambiada: queda sin motivo */
	}
	return {
		important: !!r.important,
		priority: priorityOf(r),
		category: (CATEGORIES as readonly string[]).includes(r.category) ? (r.category as Category) : 'notificaciones',
		reason: note.reason ?? '',
		action: note.action ?? null,
		due: note.due ?? null,
		source: r.source as LabelSource
	};
}

export function getLabels(keys: { account: number; mid: string }[]): Map<string, Label> {
	const out = new Map<string, Label>();
	if (!keys.length) return out;
	const q = db.prepare('SELECT * FROM mail_labels WHERE account = ? AND mid = ?');
	for (const k of keys) {
		const r = q.get(k.account, k.mid) as Row | undefined;
		if (r) out.set(`${k.account}:${k.mid}`, toLabel(r));
	}
	return out;
}

export function hasLabel(account: number, mid: string): boolean {
	return !!db.prepare('SELECT 1 FROM mail_labels WHERE account = ? AND mid = ?').get(account, mid);
}

export function setLabel(account: number, mid: string, l: Omit<Label, 'source' | 'important'> & { important?: boolean }, source: LabelSource) {
	// Lo que marcas tú a mano no lo pisa ninguna clasificación automática
	const cur = db.prepare('SELECT source FROM mail_labels WHERE account = ? AND mid = ?').get(account, mid) as { source: string } | undefined;
	if (cur?.source === 'manual' && source !== 'manual') return;
	const note = encrypt(JSON.stringify({ reason: l.reason.slice(0, 200), action: l.action?.slice(0, 120) ?? null, due: l.due }), `${AAD}:${account}:${mid}`);
	const important = l.priority === 'urgent' || l.priority === 'important';
	db.prepare(
		`INSERT INTO mail_labels (account, mid, important, priority, category, note, source, created_at) VALUES (?,?,?,?,?,?,?,?)
		 ON CONFLICT(account, mid) DO UPDATE SET important = excluded.important, priority = excluded.priority, category = excluded.category, note = excluded.note, source = excluded.source`
	).run(account, mid, important ? 1 : 0, l.priority, l.category, note, source, Date.now());
}

/** Cambia la prioridad a mano (manda sobre la clasificación automática), sin perder lo demás */
export function setPriority(account: number, mid: string, priority: Priority) {
	const cur = getLabels([{ account, mid }]).get(`${account}:${mid}`);
	setLabel(
		account,
		mid,
		{ category: cur?.category ?? 'personal', reason: cur?.reason || 'Lo has marcado tú', action: cur?.action ?? null, due: cur?.due ?? null, priority },
		'manual'
	);
}

/** Para volver a clasificar con la IA: quita las etiquetas automáticas recientes (no las tuyas ni las de reglas) */
export function forgetAiLabels(days = 14): number {
	return db.prepare("DELETE FROM mail_labels WHERE source = 'ai' AND created_at >= ?").run(Date.now() - days * 86_400_000).changes;
}

/** Cambia solo si es importante (lo marcas tú), sin perder la categoría ni el motivo */
export function markImportant(account: number, mid: string, important: boolean) {
	const cur = getLabels([{ account, mid }]).get(`${account}:${mid}`);
	setLabel(
		account,
		mid,
		{
			category: cur?.category ?? 'personal',
			reason: cur?.reason || (important ? 'Lo has marcado tú' : ''),
			action: cur?.action ?? null,
			due: cur?.due ?? null,
			priority: important ? (cur?.priority === 'urgent' ? 'urgent' : 'important') : cur && (cur.priority === 'low' || LOW_CATS.has(cur.category)) ? 'low' : 'normal'
		},
		'manual'
	);
}

// ---- Reglas por remitente -------------------------------------------------------

export type Rule = { id: number; pattern: string; important: boolean };

/** «ana@uni.example» o «@uni.example» (todo el dominio, y sus subdominios) */
export function normalizePattern(raw: string): string | null {
	const s = raw.trim().toLowerCase();
	if (/^[^\s@]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(s)) return s;
	const d = s.replace(/^@/, '');
	if (/^[a-z0-9.-]+\.[a-z]{2,}$/.test(d)) return `@${d}`;
	return null;
}

export function listRules(): Rule[] {
	return (db.prepare('SELECT id, pattern, important FROM mail_rules ORDER BY pattern').all() as { id: number; pattern: string; important: number }[]).map((r) => ({
		...r,
		important: !!r.important
	}));
}

export function addRule(raw: string, important: boolean): Rule {
	const pattern = normalizePattern(raw);
	if (!pattern) throw new Error('Pon un correo (ana@uni.example) o un dominio (@uni.example)');
	db.prepare('INSERT INTO mail_rules (pattern, important, created_at) VALUES (?,?,?) ON CONFLICT(pattern) DO UPDATE SET important = excluded.important').run(
		pattern,
		important ? 1 : 0,
		Date.now()
	);
	return listRules().find((r) => r.pattern === pattern)!;
}

export function deleteRule(id: number) {
	db.prepare('DELETE FROM mail_rules WHERE id = ?').run(id);
}

/** La regla que se aplica a una dirección: la del correo exacto gana a la del dominio */
export function ruleFor(address: string): Rule | null {
	const a = address.trim().toLowerCase();
	if (!a.includes('@')) return null;
	const rules = listRules();
	const exact = rules.find((r) => r.pattern === a);
	if (exact) return exact;
	const domain = a.split('@')[1];
	return rules.filter((r) => r.pattern.startsWith('@') && (domain === r.pattern.slice(1) || domain.endsWith(`.${r.pattern.slice(1)}`))).sort((x, y) => y.pattern.length - x.pattern.length)[0] ?? null;
}

/** Limpieza: etiquetas de más de 90 días */
export function pruneLabels() {
	db.prepare('DELETE FROM mail_labels WHERE created_at < ?').run(Date.now() - 90 * 86_400_000);
}
