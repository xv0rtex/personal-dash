// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Microsoft 365 (el Outlook de la uni) por IMAP con OAuth: sin contraseñas. Inicias sesión con
// Microsoft una vez, el dashboard guarda el token de refresco CIFRADO y con él pide un token de
// acceso de 1 h cuando hace falta. Microsoft cambia el de refresco a menudo: se guarda el nuevo.
import { createHash, randomBytes } from 'node:crypto';
import { config } from './config';
import { db } from './db';
import { decrypt, encrypt } from './secret';

const SCOPES = 'https://outlook.office.com/IMAP.AccessAsUser.All offline_access openid email profile';
const base = () => `${config.msAuthority}/${encodeURIComponent(config.msTenant)}/oauth2/v2.0`;
const aad = (id: number) => `mail-account:${id}`;
const b64url = (b: Buffer) => b.toString('base64url');

export const microsoftEnabled = () => !!(config.msClientId && config.msClientSecret);
export const microsoftRedirect = () => `${config.origin}/api/mail/oauth/microsoft`;

// Intentos de conexión en curso (10 min): state → verificador PKCE
const pending = new Map<string, { verifier: string; at: number }>();

export function microsoftAuthUrl(): string {
	if (!microsoftEnabled()) throw new Error('Falta MS_CLIENT_ID y MS_CLIENT_SECRET en el .env');
	for (const [k, v] of pending) if (Date.now() - v.at > 10 * 60_000) pending.delete(k);
	const state = b64url(randomBytes(24));
	const verifier = b64url(randomBytes(48));
	pending.set(state, { verifier, at: Date.now() });
	const q = new URLSearchParams({
		client_id: config.msClientId,
		response_type: 'code',
		redirect_uri: microsoftRedirect(),
		response_mode: 'query',
		scope: SCOPES,
		state,
		code_challenge: b64url(createHash('sha256').update(verifier).digest()),
		code_challenge_method: 'S256',
		prompt: 'select_account'
	});
	return `${base()}/authorize?${q}`;
}

type TokenResponse = { access_token?: string; refresh_token?: string; expires_in?: number; id_token?: string; error?: string; error_description?: string };

/** Traduce los errores de Microsoft a algo que se entienda */
export function microsoftError(code: string, description = ''): string {
	const d = `${code} ${description}`;
	if (/AADSTS65001|AADSTS90094|admin|consent_required|interaction_required.*consent/i.test(d))
		return 'Tu universidad pide que un administrador apruebe esta app para leer el correo. Sin esa aprobación no se puede conectar: la alternativa es reenviar el correo de la uni a tu Gmail.';
	if (/AADSTS50020|AADSTS50194|not supported|tenant/i.test(d))
		return 'Esa cuenta no puede entrar con esta app: revisa que la app de Azure admita cuentas de cualquier organización (multiinquilino).';
	if (/invalid_grant|AADSTS70008|AADSTS700082|AADSTS50173|expired/i.test(d)) return 'Microsoft ha caducado el acceso: vuelve a conectar la cuenta en Ajustes › Correo.';
	if (/invalid_client|AADSTS7000215|AADSTS7000222/i.test(d)) return 'El secreto de la app de Azure no vale o ha caducado: genera otro y ponlo en MS_CLIENT_SECRET.';
	if (/access_denied/i.test(d)) return 'Has cancelado el inicio de sesión con Microsoft.';
	return description.split(/\r?\n/)[0].slice(0, 200) || code;
}

async function tokenRequest(params: Record<string, string>): Promise<TokenResponse> {
	const ctrl = new AbortController();
	const t = setTimeout(() => ctrl.abort(), 15_000);
	try {
		const res = await fetch(`${base()}/token`, {
			method: 'POST',
			headers: { 'content-type': 'application/x-www-form-urlencoded' },
			body: new URLSearchParams({ client_id: config.msClientId, client_secret: config.msClientSecret, ...params }),
			signal: ctrl.signal
		});
		const j = (await res.json().catch(() => ({}))) as TokenResponse;
		if (!res.ok || !j.access_token) throw new Error(microsoftError(j.error ?? String(res.status), j.error_description));
		return j;
	} catch (e) {
		if (e instanceof Error && e.name === 'AbortError') throw new Error('Microsoft no responde');
		throw e;
	} finally {
		clearTimeout(t);
	}
}

/** Vuelta de Microsoft con el código: lo cambia por los tokens y saca tu correo. */
export async function microsoftExchange(code: string, state: string): Promise<{ email: string; refresh: string; access: string }> {
	const p = pending.get(state);
	pending.delete(state);
	if (!p || Date.now() - p.at > 10 * 60_000) throw new Error('El inicio de sesión ha caducado o no viene de aquí: vuelve a intentarlo.');
	const j = await tokenRequest({ grant_type: 'authorization_code', code, redirect_uri: microsoftRedirect(), code_verifier: p.verifier, scope: SCOPES });
	if (!j.refresh_token) throw new Error('Microsoft no ha dado acceso permanente (falta offline_access).');
	let email = '';
	try {
		const claims = JSON.parse(Buffer.from((j.id_token ?? '').split('.')[1] ?? '', 'base64url').toString('utf8')) as { preferred_username?: string; email?: string; upn?: string };
		email = claims.email || claims.preferred_username || claims.upn || '';
	} catch {
		/* sin id_token */
	}
	if (!email.includes('@')) throw new Error('Microsoft no ha dicho qué cuenta es (falta el permiso «email»).');
	remember(0, j);
	return { email: email.toLowerCase(), refresh: j.refresh_token, access: j.access_token! };
}

// Tokens de acceso en memoria (nunca en disco)
const access = new Map<number, { token: string; exp: number }>();
function remember(id: number, j: TokenResponse) {
	if (id && j.access_token) access.set(id, { token: j.access_token, exp: Date.now() + (j.expires_in ?? 3600) * 1000 });
}

/** Un token de acceso válido para la cuenta (pide otro con el de refresco si hace falta). */
export async function microsoftAccessToken(id: number, secret: string): Promise<string> {
	const hit = access.get(id);
	if (hit && hit.exp - Date.now() > 5 * 60_000) return hit.token;
	if (!microsoftEnabled()) throw new Error('Falta MS_CLIENT_ID y MS_CLIENT_SECRET en el .env');
	const { refresh } = JSON.parse(decrypt(secret, aad(id))) as { refresh: string };
	const j = await tokenRequest({ grant_type: 'refresh_token', refresh_token: refresh, scope: SCOPES });
	// Microsoft rota el token de refresco: se guarda el nuevo (cifrado)
	if (j.refresh_token && j.refresh_token !== refresh)
		db.prepare('UPDATE mail_accounts SET secret = ? WHERE id = ?').run(encrypt(JSON.stringify({ refresh: j.refresh_token }), aad(id)), id);
	remember(id, j);
	return j.access_token!;
}

export function forgetMicrosoftToken(id: number) {
	access.delete(id);
}
