// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import {
	generateAuthenticationOptions,
	generateRegistrationOptions,
	verifyAuthenticationResponse,
	verifyRegistrationResponse
} from '@simplewebauthn/server';
import type {
	AuthenticationResponseJSON,
	RegistrationResponseJSON
} from '@simplewebauthn/server';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Cookies } from '@sveltejs/kit';
import { config, OWNER } from './config';
import { db, getSetting, setSetting } from './db';

export const SESSION_COOKIE = 'vida_session';
const CHALLENGE_COOKIE = 'vida_challenge';
const CHALLENGE_TTL = 5 * 60 * 1000;

type CredentialRow = {
	id: string;
	public_key: Buffer;
	counter: number;
	transports: string | null;
	name: string;
	created_at: number;
	last_used_at: number | null;
	kind: CredentialKind;
};

/**
 * passkey: guardada en el dispositivo y con Face ID, huella o PIN (lo normal).
 * key: llave de seguridad U2F (el Flipper Zero, llaves antiguas): no guarda la credencial ni
 * pide PIN, basta con tenerla y pulsar. Plan B por si no tienes el móvil a mano; entra con su
 * propio botón y solo con las llaves registradas como tales.
 */
export type CredentialKind = 'passkey' | 'key';
/** diary: abrir el diario. Reto propio: ni el de entrar vale para abrirlo ni al revés */
type ChallengeKind = 'reg' | 'reg-key' | 'auth' | 'auth-key' | 'diary';

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
const isProd = () => config.origin.startsWith('https://');

function userId(): Uint8Array {
	let id = getSetting('auth.userId');
	if (!id) {
		id = randomBytes(32).toString('base64url');
		setSetting('auth.userId', id);
	}
	return new Uint8Array(Buffer.from(id, 'base64url'));
}

export function credentialCount(): number {
	return (db.prepare('SELECT COUNT(*) AS n FROM credentials').get() as { n: number }).n;
}

export function listCredentials() {
	return db
		.prepare('SELECT id, name, created_at, last_used_at, kind FROM credentials ORDER BY created_at')
		.all() as Pick<CredentialRow, 'id' | 'name' | 'created_at' | 'last_used_at' | 'kind'>[];
}

export function keyCount(): number {
	return (db.prepare("SELECT COUNT(*) AS n FROM credentials WHERE kind = 'key'").get() as { n: number }).n;
}

export function setupTokenMatches(token: string | null | undefined): boolean {
	if (!config.setupToken || !token) return false;
	// Solo para la primera passkey (o para recuperar con SETUP_RECOVERY=1): si no, sería una puerta
	// trasera permanente para registrar passkeys (auditoría M4)
	if (credentialCount() > 0 && !config.setupRecovery) return false;
	const a = Buffer.from(sha256(config.setupToken));
	const b = Buffer.from(sha256(token));
	return timingSafeEqual(a, b);
}

// ---- Retos (challenge) ----------------------------------------------------
function storeChallenge(cookies: Cookies, challenge: string, kind: ChallengeKind) {
	const id = randomBytes(16).toString('base64url');
	db.prepare('DELETE FROM challenges WHERE expires_at < ?').run(Date.now());
	db.prepare('INSERT INTO challenges (id, challenge, kind, expires_at) VALUES (?,?,?,?)').run(
		id,
		challenge,
		kind,
		Date.now() + CHALLENGE_TTL
	);
	cookies.set(CHALLENGE_COOKIE, id, {
		path: '/',
		httpOnly: true,
		sameSite: 'strict',
		secure: isProd(),
		maxAge: CHALLENGE_TTL / 1000
	});
}

function takeChallenge(cookies: Cookies, kinds: ChallengeKind[]): { challenge: string; kind: ChallengeKind } | null {
	const id = cookies.get(CHALLENGE_COOKIE);
	if (!id) return null;
	cookies.delete(CHALLENGE_COOKIE, { path: '/' });
	const row = db
		.prepare('SELECT challenge, kind, expires_at FROM challenges WHERE id = ?')
		.get(id) as { challenge: string; kind: string; expires_at: number } | undefined;
	db.prepare('DELETE FROM challenges WHERE id = ?').run(id);
	if (!row || !kinds.includes(row.kind as ChallengeKind) || row.expires_at < Date.now()) return null;
	return { challenge: row.challenge, kind: row.kind as ChallengeKind };
}

// ---- Registro -------------------------------------------------------------
export async function registrationOptions(cookies: Cookies, kind: CredentialKind = 'passkey') {
	const existing = db.prepare('SELECT id, transports FROM credentials').all() as {
		id: string;
		transports: string | null;
	}[];
	const options = await generateRegistrationOptions({
		rpName: config.rpName,
		rpID: config.rpId,
		userName: OWNER,
		userDisplayName: OWNER,
		userID: userId() as Uint8Array<ArrayBuffer>,
		attestationType: 'none',
		excludeCredentials: existing.map((c) => ({
			id: c.id,
			transports: c.transports ? JSON.parse(c.transports) : undefined
		})),
		authenticatorSelection:
			kind === 'key'
				? { residentKey: 'discouraged', userVerification: 'discouraged', authenticatorAttachment: 'cross-platform' }
				: { residentKey: 'required', userVerification: 'required' }
	});
	storeChallenge(cookies, options.challenge, kind === 'key' ? 'reg-key' : 'reg');
	return options;
}

export async function verifyRegistration(
	cookies: Cookies,
	response: RegistrationResponseJSON,
	name: string
) {
	const ch = takeChallenge(cookies, ['reg', 'reg-key']);
	if (!ch) throw new Error('El reto ha caducado, vuelve a intentarlo.');
	const kind: CredentialKind = ch.kind === 'reg-key' ? 'key' : 'passkey';
	const verification = await verifyRegistrationResponse({
		response,
		expectedChallenge: ch.challenge,
		expectedOrigin: config.origin,
		expectedRPID: config.rpId,
		requireUserVerification: kind === 'passkey'
	});
	if (!verification.verified) throw new Error('No se pudo verificar la passkey.');
	const { credential } = verification.registrationInfo;
	db.prepare(
		'INSERT INTO credentials (id, public_key, counter, transports, name, created_at, kind) VALUES (?,?,?,?,?,?,?)'
	).run(
		credential.id,
		Buffer.from(credential.publicKey),
		credential.counter,
		JSON.stringify(credential.transports ?? []),
		name.slice(0, 60) || (kind === 'key' ? 'Llave de seguridad' : 'Passkey'),
		Date.now(),
		kind
	);
	return credential.id;
}

// ---- Login ----------------------------------------------------------------
export async function authenticationOptions(cookies: Cookies, kind: CredentialKind = 'passkey') {
	if (kind === 'key') {
		// Las llaves U2F no guardan la credencial: hay que decirle al navegador cuáles valen
		const keys = db.prepare("SELECT id, transports FROM credentials WHERE kind = 'key'").all() as { id: string; transports: string | null }[];
		if (!keys.length) throw new Error('No tienes ninguna llave de seguridad registrada. Añádela en Ajustes › Passkeys.');
		const options = await generateAuthenticationOptions({
			rpID: config.rpId,
			userVerification: 'discouraged',
			allowCredentials: keys.map((k) => ({ id: k.id, transports: k.transports ? JSON.parse(k.transports) : undefined }))
		});
		storeChallenge(cookies, options.challenge, 'auth-key');
		return options;
	}
	const options = await generateAuthenticationOptions({
		rpID: config.rpId,
		userVerification: 'required'
		// sin allowCredentials: passkeys descubribles, el navegador ofrece las tuyas
	});
	storeChallenge(cookies, options.challenge, 'auth');
	return options;
}

/** Volver a pedir la passkey con la sesión ya abierta. Siempre con Face ID, huella o PIN. */
export async function diaryOptions(cookies: Cookies) {
	const options = await generateAuthenticationOptions({ rpID: config.rpId, userVerification: 'required' });
	storeChallenge(cookies, options.challenge, 'diary');
	return options;
}
/** Para el diario no valen ni la contraseña ni las llaves sin PIN */
export const verifyDiaryPasskey = (cookies: Cookies, response: AuthenticationResponseJSON) => verifyAuthentication(cookies, response, ['diary']);

export async function verifyAuthentication(cookies: Cookies, response: AuthenticationResponseJSON, kinds: ChallengeKind[] = ['auth', 'auth-key']) {
	const ch = takeChallenge(cookies, kinds);
	if (!ch) throw new Error('El reto ha caducado, vuelve a intentarlo.');
	const row = db.prepare('SELECT * FROM credentials WHERE id = ?').get(response.id) as
		| CredentialRow
		| undefined;
	if (!row) throw new Error('Passkey desconocida.');
	// Sin verificación de usuario (PIN, huella) solo entran las llaves registradas como tales
	const byKey = ch.kind === 'auth-key';
	if (ch.kind === 'diary' && row.kind !== 'passkey') throw new Error('El diario solo se abre con una passkey.');
	if (byKey && row.kind !== 'key') throw new Error('Esa no es una llave de seguridad registrada.');
	const verification = await verifyAuthenticationResponse({
		response,
		expectedChallenge: ch.challenge,
		expectedOrigin: config.origin,
		expectedRPID: config.rpId,
		requireUserVerification: !byKey,
		credential: {
			id: row.id,
			publicKey: new Uint8Array(row.public_key),
			counter: row.counter,
			transports: row.transports ? JSON.parse(row.transports) : undefined
		}
	});
	if (!verification.verified) throw new Error('No se pudo verificar la passkey.');
	db.prepare('UPDATE credentials SET counter = ?, last_used_at = ? WHERE id = ?').run(
		verification.authenticationInfo.newCounter,
		Date.now(),
		row.id
	);
	return row.id;
}

// ---- Sesiones -------------------------------------------------------------
/** credentialId: la passkey con la que entraste, o null si fue con usuario y contraseña. */
export function createSession(cookies: Cookies, credentialId: string | null, userAgent: string | null) {
	const token = randomBytes(32).toString('base64url');
	const expires = Date.now() + config.sessionDays * 86400000;
	db.prepare(
		'INSERT INTO sessions (id, credential_id, created_at, expires_at, user_agent) VALUES (?,?,?,?,?)'
	).run(sha256(token), credentialId, Date.now(), expires, userAgent?.slice(0, 200) ?? null);
	cookies.set(SESSION_COOKIE, token, {
		path: '/',
		httpOnly: true,
		sameSite: 'lax',
		secure: isProd(),
		maxAge: config.sessionDays * 86400
	});
}

export function validateSession(cookies: Cookies): { id: string } | null {
	const token = cookies.get(SESSION_COOKIE);
	if (!token) return null;
	const id = sha256(token);
	const row = db.prepare('SELECT id, expires_at, created_at FROM sessions WHERE id = ?').get(id) as
		| { id: string; expires_at: number; created_at: number }
		| undefined;
	if (!row) return null;
	// Caducada, o más vieja que el tope (aunque se haya ido renovando): fuera (auditoría M3)
	const cap = row.created_at + config.sessionMaxDays * 86400000;
	if (row.expires_at < Date.now() || cap < Date.now()) {
		db.prepare('DELETE FROM sessions WHERE id = ?').run(id);
		return null;
	}
	// Renovación deslizante: si queda menos de la mitad, alargamos.
	const half = (config.sessionDays * 86400000) / 2;
	if (row.expires_at - Date.now() < half && row.expires_at < cap) {
		const expires = Math.min(cap, Date.now() + config.sessionDays * 86400000);
		db.prepare('UPDATE sessions SET expires_at = ? WHERE id = ?').run(expires, id);
		cookies.set(SESSION_COOKIE, token, {
			path: '/',
			httpOnly: true,
			sameSite: 'lax',
			secure: isProd(),
			maxAge: Math.max(60, Math.round((expires - Date.now()) / 1000))
		});
	}
	return { id };
}

export type SessionInfo = { id: string; created_at: number; expires_at: number; user_agent: string | null; credential: string | null; current: boolean };

/** Las sesiones abiertas (para verlas y cerrarlas en Ajustes › Passkeys) */
export function listSessions(currentId: string | null): SessionInfo[] {
	db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
	const rows = db
		.prepare('SELECT s.id, s.created_at, s.expires_at, s.user_agent, c.name AS credential FROM sessions s LEFT JOIN credentials c ON c.id = s.credential_id ORDER BY s.created_at DESC')
		.all() as Omit<SessionInfo, 'current'>[];
	// El id se da recortado: basta para cerrarla y no sirve para nada más (es el sha256 del token)
	return rows.map((r) => ({ ...r, id: r.id.slice(0, 16), current: r.id === currentId }));
}

/** Cierra una sesión (por el principio de su id) o todas menos la actual */
export function revokeSessions(opts: { id?: string; others?: boolean }, currentId: string): number {
	if (opts.others) return db.prepare('DELETE FROM sessions WHERE id != ?').run(currentId).changes;
	if (!opts.id || opts.id.length < 16) return 0;
	return db.prepare('DELETE FROM sessions WHERE substr(id, 1, 16) = ? AND id != ?').run(opts.id.slice(0, 16), currentId).changes;
}

export function destroySession(cookies: Cookies) {
	const token = cookies.get(SESSION_COOKIE);
	if (token) db.prepare('DELETE FROM sessions WHERE id = ?').run(sha256(token));
	cookies.delete(SESSION_COOKIE, { path: '/' });
}

export function deleteCredential(id: string) {
	if (credentialCount() <= 1) throw new Error('No puedes borrar tu última passkey.');
	db.prepare('DELETE FROM credentials WHERE id = ?').run(id);
	// Y las sesiones que se abrieron con ella: quitar una passkey (perdida o robada) cierra lo suyo
	db.prepare('DELETE FROM sessions WHERE credential_id = ?').run(id);
}

export function renameCredential(id: string, name: string) {
	db.prepare('UPDATE credentials SET name = ? WHERE id = ?').run(name.slice(0, 60), id);
}

// ---- Limitador simple para los endpoints de auth -------------------------
const hits = new Map<string, number[]>();
export function rateLimited(key: string, max = 10, windowMs = 60_000): boolean {
	const now = Date.now();
	// Que no crezca sin fin: de vez en cuando, fuera lo que ya no cuenta
	if (hits.size > 2000) for (const [k, v] of hits) if (!v.some((t) => now - t < 3_600_000)) hits.delete(k);
	const arr = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
	arr.push(now);
	hits.set(key, arr);
	return arr.length > max;
}
