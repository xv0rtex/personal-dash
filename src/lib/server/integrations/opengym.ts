// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// openGym, donde apunta los entrenos. El aviso al terminar (webhook) no necesita nada de esto: el
// token (Ajustes › Integraciones › Tokens de API) trae además lo anterior, las correcciones, las
// actividades y el plan semanal. Solo se lee.
import { config } from '../config';

async function get(path: string, timeoutMs = 15_000): Promise<Record<string, unknown>> {
	let res: Response;
	try {
		res = await fetch(`${config.opengymUrl}/api/token/${path}`, {
			headers: { Authorization: `Bearer ${config.opengymToken}`, Accept: 'application/json' },
			// Si delante hay una página de acceso, que se note
			redirect: 'manual',
			signal: AbortSignal.timeout(timeoutMs)
		});
	} catch (e) {
		if (e instanceof Error && e.name === 'TimeoutError') throw new Error(`openGym no responde (${timeoutMs / 1000} s)`);
		throw new Error(`No llego a openGym (${config.opengymUrl}): ${((e as Error).cause as Error)?.message ?? (e as Error).message}`);
	}
	if (res.status === 401) throw new Error('openGym no acepta el token: ha caducado o lo has revocado. Crea otro en Ajustes › Integraciones › Tokens de API y ponlo en OPENGYM_TOKEN.');
	if (res.status >= 300 && res.status < 400) throw new Error('openGym pide iniciar sesión antes de llegar: usa en OPENGYM_URL una dirección sin esa página delante.');
	if (res.status === 404) throw new Error('Tu openGym no tiene tokens de API: actualízalo.');
	if (!res.ok) throw new Error(`openGym respondió ${res.status}`);
	const body = await res.json().catch(() => null);
	if (!body || typeof body !== 'object') throw new Error('Eso no parece openGym: revisa OPENGYM_URL');
	return body as Record<string, unknown>;
}

/** Cambia cada vez que guarda algo */
export const revision = async (): Promise<string> => {
	const r = await get('data/rev');
	return `${r.wid ?? ''}:${r.rev ?? 0}`;
};
export const state = async (): Promise<unknown> => (await get('data', 40_000)).state;

/** Qué deja ver el token y cuándo caduca */
export async function tokenInfo(): Promise<{ workouts: boolean; plans: boolean; exp: number | null }> {
	const t = (await get('me')).token as { scopes?: Record<string, string>; exp?: number | null } | undefined;
	const sees = (k: string) => ['view', 'apply'].includes(t?.scopes?.[k] ?? 'off');
	return { workouts: sees('workouts'), plans: sees('plans'), exp: t?.exp ?? null };
}
