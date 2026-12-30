// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Billetes de llamada firmados con VOICE_SECRET (HMAC-SHA256): los da el dashboard
// para la web y este mismo servicio para el teléfono. Duran un minuto y solo valen una vez.
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { config } from './config.js';

const used = new Map<string, number>();

export function verifyTicket(ticket: string | null): boolean {
	if (!ticket || !config.secret) return false;
	const [payload, sig] = ticket.split('.');
	if (!payload || !sig) return false;
	const expected = createHmac('sha256', config.secret).update(payload).digest();
	let given: Buffer;
	try {
		given = Buffer.from(sig, 'base64url');
	} catch {
		return false;
	}
	if (given.length !== expected.length || !timingSafeEqual(given, expected)) return false;
	let data: { exp?: number; n?: string };
	try {
		data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
	} catch {
		return false;
	}
	const now = Date.now();
	if (!data.exp || data.exp < now || !data.n) return false;
	for (const [k, exp] of used) if (exp < now) used.delete(k);
	if (used.has(data.n)) return false;
	used.set(data.n, data.exp);
	return true;
}

export function signTicket(ttlMs = 60_000): string {
	const payload = Buffer.from(JSON.stringify({ exp: Date.now() + ttlMs, n: randomBytes(16).toString('base64url') })).toString('base64url');
	const sig = createHmac('sha256', config.secret).update(payload).digest('base64url');
	return `${payload}.${sig}`;
}
