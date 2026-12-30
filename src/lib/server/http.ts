// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error } from '@sveltejs/kit';
import { isIP } from 'node:net';
import { config } from './config';

/** Lee JSON del cuerpo y falla con 400 si no es válido. */
export async function body<T = Record<string, unknown>>(request: Request): Promise<T> {
	try {
		return (await request.json()) as T;
	} catch {
		error(400, 'JSON no válido');
	}
}

export const str = (v: unknown, max = 500): string =>
	typeof v === 'string' ? v.trim().slice(0, max) : '';

export const isHHMM = (v: unknown): v is string =>
	typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);

export const isDate = (v: unknown): v is string =>
	typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);

export function errMsg(e: unknown): string {
	return e instanceof Error ? e.message : String(e);
}

/**
 * IP del cliente para el limitador. Con ADDRESS_HEADER configurado, adapter-node
 * lanza un error si la cabecera no viene (p. ej. entrando por la LAN sin el túnel),
 * así que en ese caso agrupamos como "desconocida" en vez de romper el login.
 */
/**
 * La IP real de quien pide (auditoría A5). Si el dashboard solo escucha en 127.0.0.1 (DASH_BIND),
 * lo único que le llega es cloudflared de esta misma máquina, así que su CF-Connecting-IP es de fiar
 * y los limitadores van por IP de verdad (si no, todo internet sería «la IP de cloudflared» y 5
 * intentos de cualquiera bloquearían a todos). Escuchando en la LAN, esa cabecera se podría
 * inventar: entonces no se usa.
 */
export function realIp(request: Request, peer: () => string): string {
	let ip = '';
	try {
		ip = peer();
	} catch {
		/* ADDRESS_HEADER sin la cabecera */
	}
	const cf = request.headers.get('cf-connecting-ip')?.trim();
	if (cf && config.trustProxyHeader && isIP(cf)) return cf;
	return ip || 'unknown';
}

export function clientIp(getClientAddress: () => string, request?: Request): string {
	if (request) return realIp(request, getClientAddress);
	try {
		return getClientAddress();
	} catch {
		return 'unknown';
	}
}
