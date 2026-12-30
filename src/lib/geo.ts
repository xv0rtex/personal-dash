// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// La ubicación de este dispositivo para el tiempo. Se activa a mano en cada uno.
import { api } from './api';
import { EVERY, forgetsPermission, shouldLook } from './geo-rules';

const KEY = 'dash.geo';
const LAST = 'dash.geo.last';
let last = 0;

export const geoOn = () => {
	try {
		return localStorage.getItem(KEY) === '1';
	} catch {
		return false;
	}
};
const remember = (on: boolean) => {
	try {
		if (on) localStorage.setItem(KEY, '1');
		else localStorage.removeItem(KEY);
	} catch {
		/* sin almacenamiento: habrá que tocarlo cada vez */
	}
};

const stored = () => {
	try {
		return Number(localStorage.getItem(LAST)) || 0;
	} catch {
		return 0;
	}
};
/** Se apunta al preguntar, conteste lo que conteste */
const asked = () => {
	last = Date.now();
	try {
		localStorage.setItem(LAST, String(last));
	} catch {
		/* sin almacenamiento */
	}
};

const position = () =>
	new Promise<GeolocationPosition>((ok, no) =>
		navigator.geolocation.getCurrentPosition(ok, no, { enableHighAccuracy: false, timeout: 15_000, maximumAge: EVERY })
	);

/** Pide la ubicación y la manda a tu servidor, recortada a unos 100 m. */
export async function locate(): Promise<{ place: string; changed: boolean }> {
	if (!('geolocation' in navigator)) throw new Error('Este navegador no da la ubicación');
	asked();
	let p: GeolocationPosition;
	try {
		p = await position();
	} catch (e) {
		if ((e as GeolocationPositionError).code === 1) {
			remember(false);
			throw new Error('Este dispositivo no deja ver la ubicación. Dale permiso a la web en sus ajustes y vuelve a tocar el sitio');
		}
		throw new Error('No he podido saber dónde estás. Prueba otra vez en un momento');
	}
	const cut = (n: number) => Math.round(n * 1000) / 1000;
	const r = await api<{ place: string; changed: boolean }>('/api/here', { body: { lat: cut(p.coords.latitude), lon: cut(p.coords.longitude) } });
	remember(true);
	return r;
}

/** Al abrir Hoy o volver a ella: solo si ya lo activaste aquí, y en el iPhone sin preguntar cada vez que la abres. */
export async function locateQuietly(): Promise<boolean> {
	if (!geoOn() || document.visibilityState !== 'visible') return false;
	const forgets = forgetsPermission(navigator.userAgent, navigator.maxTouchPoints);
	if (!shouldLook({ now: Date.now(), session: last, stored: stored(), forgets })) return false;
	try {
		return (await locate()).changed;
	} catch {
		return false;
	}
}

export async function geoOff() {
	remember(false);
	last = 0;
	await api('/api/here', { method: 'DELETE' });
}
