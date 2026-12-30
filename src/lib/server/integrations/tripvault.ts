// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// TripVault, tu web de viajes: los hechos, los planeados y dónde fue cada uno.
// Con un token propio (TRIPVAULT_TOKEN) se leen y se añaden; cambiar o borrar, solo en su web.
// POST /api/v1/viajes recibe { nombre, ubicacion, inicio, fin } y devuelve el viaje. GET responde:
//   { "viajes": [{ "id": 1, "nombre": "Marruecos", "inicio": "2026-08-20", "fin": "2026-08-30",
//                  "url": "https://…/viajes/1", "lugares": [{ "nombre": "Marrakech", "pais": "Marruecos", "lat": 31.63, "lng": -7.99 }] }] }
import { config } from '../config';
import { cached, invalidate } from '../cache';
import { todayISO } from '#lib/time.ts';
import { byDateDesc, parseNewTrip, toTrip, type Trip } from '#lib/travel-rules.ts';

async function call(init: RequestInit, timeoutMs: number): Promise<unknown> {
	let res: Response;
	try {
		res = await fetch(`${config.tripvaultUrl}/api/v1/viajes`, {
			...init,
			headers: { Authorization: `Bearer ${config.tripvaultToken}`, Accept: 'application/json', ...init.headers },
			// Si pide iniciar sesión, que se note: no seguir hasta la página de acceso
			redirect: 'manual',
			signal: AbortSignal.timeout(timeoutMs)
		});
	} catch (e) {
		if (e instanceof Error && e.name === 'TimeoutError') throw new Error(`TripVault no responde (${timeoutMs / 1000} s)`);
		throw new Error(`No llego a TripVault (${config.tripvaultUrl}): ${((e as Error).cause as Error)?.message ?? (e as Error).message}`);
	}
	const write = init.method === 'POST';
	// La primera versión de su API solo leía: ahí crear da 403 o 405
	if (write && (res.status === 403 || res.status === 405)) throw new Error('Tu TripVault todavía no deja añadir viajes desde aquí: actualízalo.');
	if (res.status === 401 || res.status === 403) throw new Error('TripVault no acepta el token: TRIPVAULT_TOKEN tiene que ser igual que APP_PANEL_TOKEN en TripVault.');
	if (res.status === 404 || (res.status >= 300 && res.status < 400)) throw new Error('Tu TripVault no tiene la API de viajes: actualízalo y pon APP_PANEL_TOKEN y APP_PANEL_USUARIO en su .env.');
	if (res.status === 422) throw new Error('TripVault no encuentra tu usuario: revisa APP_PANEL_USUARIO en su .env.');
	if (!res.ok) throw new Error(`TripVault respondió ${res.status}`);
	return res.json().catch(() => null);
}

async function load(): Promise<unknown[]> {
	const body = (await call({}, 10_000)) as { viajes?: unknown } | null;
	if (!Array.isArray(body?.viajes)) throw new Error('TripVault ha respondido algo que no entiendo');
	return body.viajes;
}

/** Crea un viaje en tu usuario de TripVault, que busca el sitio en el mapa (por eso puede tardar). */
export async function addTrip(input: Record<string, unknown>): Promise<Trip> {
	const v = parseNewTrip(input);
	const raw = await call({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(v) }, 20_000);
	const trip = toTrip(raw, todayISO());
	if (!trip) throw new Error('TripVault ha respondido algo que no entiendo');
	invalidate('tripvault:');
	return trip;
}

/** Todos los viajes, del más reciente al más antiguo. El estado se calcula con el día de hoy. */
export async function trips(): Promise<Trip[]> {
	const raw = await cached('tripvault:viajes', 10 * 60_000, load);
	const today = todayISO();
	return raw.flatMap((r) => toTrip(r, today) ?? []).sort(byDateDesc);
}
