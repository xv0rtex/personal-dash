// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Tokens para apps propias (una del Mac, atajos…): acceden a /api/v1 sin sesión.
// - Se enseñan una sola vez; aquí solo se guarda su SHA-256.
// - Cada token tiene permisos (scopes) y se puede revocar en Ajustes › Apps y tokens.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { db } from './db';

export const SCOPES = ['reminders', 'projects', 'chat', 'health', 'calls', 'assist', 'files', 'push', 'freno'] as const;
export type Scope = (typeof SCOPES)[number];
export const SCOPE_LABEL: Record<Scope, string> = {
	reminders: 'Recordatorios',
	projects: 'Proyectos',
	chat: 'Chat con Claude',
	health: 'Salud (pasos y sueño para los hábitos)',
	calls: 'Llamada de buenos días (el atajo de las alarmas; ve lo que tienes mañana)',
	assist: 'Altavoz de casa (Home Assistant habla con Claude)',
	files: 'Archivos (leer y escribir en tu carpeta Dash)',
	push: 'Subir un .ics al calendario del trabajo',
	freno: 'Freno al scroll (el atajo que salta al abrir Instagram)'
};

export type ApiToken = {
	id: number;
	name: string;
	prefix: string;
	scopes: Scope[];
	created_at: number;
	last_used_at: number | null;
	last_ip: string | null;
	revoked_at: number | null;
};
type Row = Omit<ApiToken, 'scopes'> & { scopes: string; hash: string };

const sha = (t: string) => createHash('sha256').update(t).digest('hex');
const toToken = ({ hash: _h, ...r }: Row): ApiToken => ({ ...r, scopes: r.scopes.split(',').filter((s): s is Scope => (SCOPES as readonly string[]).includes(s)) });

export function createToken(name: string, scopes: string[]): { token: string; info: ApiToken } {
	const n = name.trim().slice(0, 60);
	if (!n) throw new Error('Ponle un nombre (p. ej. «MacBook»)');
	const sc = [...new Set(scopes)].filter((s): s is Scope => (SCOPES as readonly string[]).includes(s));
	if (!sc.length) throw new Error('Elige al menos un permiso');
	const active = db.prepare('SELECT COUNT(*) AS n FROM api_tokens WHERE revoked_at IS NULL').get() as { n: number };
	if (active.n >= 20) throw new Error('Demasiados tokens activos: revoca alguno');
	const token = `vida_${randomBytes(32).toString('base64url')}`;
	const r = db
		.prepare('INSERT INTO api_tokens (name, prefix, hash, scopes, created_at) VALUES (?,?,?,?,?)')
		.run(n, token.slice(0, 12), sha(token), sc.join(','), Date.now());
	return { token, info: getToken(Number(r.lastInsertRowid))! };
}

export const getToken = (id: number) => {
	const r = db.prepare('SELECT * FROM api_tokens WHERE id = ?').get(id) as Row | undefined;
	return r ? toToken(r) : null;
};

export function listTokens(): ApiToken[] {
	return (db.prepare('SELECT * FROM api_tokens ORDER BY revoked_at IS NOT NULL, created_at DESC').all() as Row[]).map(toToken);
}

export function revokeToken(id: number) {
	db.prepare('UPDATE api_tokens SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL').run(Date.now(), id);
}

/** «Bearer vida_…» → el token si es válido y no está revocado. */
export function verifyToken(header: string | null, ip: string): ApiToken | null {
	const m = /^Bearer\s+(vida_[A-Za-z0-9_-]{20,})\s*$/.exec(header ?? '');
	if (!m) return null;
	const h = sha(m[1]);
	const r = db.prepare('SELECT * FROM api_tokens WHERE hash = ?').get(h) as Row | undefined;
	// Comparación en tiempo constante (aunque la búsqueda ya es por hash)
	if (!r || r.revoked_at || !timingSafeEqual(Buffer.from(r.hash), Buffer.from(h))) return null;
	// Último uso: como mucho una escritura por minuto
	if (!r.last_used_at || Date.now() - r.last_used_at > 60_000 || r.last_ip !== ip)
		db.prepare('UPDATE api_tokens SET last_used_at = ?, last_ip = ? WHERE id = ?').run(Date.now(), ip.slice(0, 64), r.id);
	return toToken(r);
}

// ---- Límite de peticiones (por token) ----------------------------------------------

const hits = new Map<string, number[]>();

/** true si se pasa: 240 peticiones por minuto en general, 20 por minuto al chat. */
export function overLimit(tokenId: number, kind: 'any' | 'chat'): boolean {
	const key = `${tokenId}:${kind}`;
	const max = kind === 'chat' ? 20 : 240;
	const now = Date.now();
	const list = (hits.get(key) ?? []).filter((t) => now - t < 60_000);
	if (list.length >= max) {
		hits.set(key, list);
		return true;
	}
	list.push(now);
	hits.set(key, list);
	return false;
}
