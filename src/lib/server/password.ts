// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Entrar con usuario y contraseña, además de con passkey. Todo sale del .env:
//   LOGIN_USER=ana
//   LOGIN_PASSWORD_HASH=scrypt:…   (lo genera: npm run password)
//   LOGIN_PASSWORD=…               (alternativa en claro, si no quieres hash)
// Sin LOGIN_USER, o sin ninguna de las dos contraseñas, el login es solo con passkey.
import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { config } from './config';

const KEYLEN = 32;
const COST = { N: 1 << 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

/** scrypt:<sal>:<hash> en base64url (sin $, que docker compose lo interpreta en el .env). */
export function hashPassword(password: string): string {
	const salt = randomBytes(16);
	return `scrypt:${salt.toString('base64url')}:${scryptSync(password, salt, KEYLEN, COST).toString('base64url')}`;
}

function parseHash(h: string): { salt: Buffer; hash: Buffer } | null {
	const m = h.match(/^scrypt:([\w-]+):([\w-]+)$/);
	if (!m) return null;
	const salt = Buffer.from(m[1], 'base64url');
	const hash = Buffer.from(m[2], 'base64url');
	return salt.length >= 8 && hash.length === KEYLEN ? { salt, hash } : null;
}

const sha = (s: string) => createHash('sha256').update(s).digest();
const sameText = (a: string, b: string) => timingSafeEqual(sha(a), sha(b));

let warned = false;
export function passwordLoginEnabled(): boolean {
	if (!config.loginUser) return false;
	if (config.loginPasswordHash) {
		if (parseHash(config.loginPasswordHash)) return true;
		if (!warned) console.error('[login] LOGIN_PASSWORD_HASH no tiene el formato bueno: genéralo con «npm run password». Login con contraseña desactivado.');
		warned = true;
		return false;
	}
	return config.loginPassword.length > 0;
}

// Hash de relleno para que un usuario incorrecto tarde lo mismo que uno correcto
const DUMMY = { salt: randomBytes(16), hash: randomBytes(KEYLEN) };

/** Comprueba usuario y contraseña en tiempo constante (no se nota cuál de los dos falla). */
export function checkPassword(user: string, password: string): boolean {
	if (!passwordLoginEnabled() || user.length > 200 || password.length > 1024) return false;
	const userOk = sameText(user.trim().toLowerCase(), config.loginUser.toLowerCase());
	let passOk: boolean;
	if (config.loginPasswordHash) {
		const h = parseHash(config.loginPasswordHash)!;
		const target = userOk ? h : DUMMY;
		passOk = timingSafeEqual(scryptSync(password, target.salt, KEYLEN, COST), target.hash);
	} else {
		scryptSync(password, DUMMY.salt, KEYLEN, COST); // mismo coste que con hash
		passOk = sameText(password, config.loginPassword);
	}
	return userOk && passOk;
}

// ---- Contra la fuerza bruta ---------------------------------------------------------
// 5 fallos desde una IP → esa IP 15 min fuera. 20 fallos en total en 15 min (desde donde sea)
// → contraseña bloqueada 15 min para todos; la passkey sigue funcionando.
const WINDOW = 15 * 60_000;
const PER_IP = 5;
const GLOBAL = 20;
const fails = new Map<string, number[]>();
let globalFails: number[] = [];

const recent = (arr: number[] | undefined, now: number) => (arr ?? []).filter((t) => now - t < WINDOW);

/** null si puede intentarlo; si no, los minutos que le quedan. */
export function lockedFor(ip: string, now = Date.now()): number | null {
	const mine = recent(fails.get(ip), now);
	globalFails = recent(globalFails, now);
	const blockers = [mine.length >= PER_IP ? mine[mine.length - PER_IP] : null, globalFails.length >= GLOBAL ? globalFails[globalFails.length - GLOBAL] : null].filter(
		(x): x is number => x !== null
	);
	if (!blockers.length) return null;
	return Math.max(1, Math.ceil((Math.max(...blockers) + WINDOW - now) / 60_000));
}

/** Apunta un fallo. Devuelve si con este se ha bloqueado (para avisar una vez). */
export function noteFailure(ip: string, now = Date.now()): 'ip' | 'global' | null {
	const mine = [...recent(fails.get(ip), now), now];
	fails.set(ip, mine);
	globalFails = [...recent(globalFails, now), now];
	if (fails.size > 5000) for (const [k, v] of fails) if (!recent(v, now).length) fails.delete(k);
	if (globalFails.length === GLOBAL) return 'global';
	if (mine.length === PER_IP) return 'ip';
	return null;
}

export function clearFailures(ip: string) {
	fails.delete(ip);
}
