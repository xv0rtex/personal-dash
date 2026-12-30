// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Dónde estás, para el tiempo. Lo dice el navegador al abrir la web, si tú lo has activado.
// Solo se guarda el último sitio (nombre y punto del sitio, no tu posición) y a qué hora fue: sin historial.
import { config } from './config';
import { getSetting, setSetting } from './db';
import { placeAt, stillThere, type Place } from './places';

const KEY = 'geo.here';

/** El sitio del que toca dar el tiempo: donde estás o, si no se sabe, casa (el primero de WEATHER_PLACES) */
export function here(): Place | undefined {
	const home = config.weatherPlaces[0];
	try {
		const p = JSON.parse(getSetting(KEY, 'null')) as (Place & { at: number }) | null;
		if (p && stillThere(p, home, Date.now())) return { name: p.name, lat: p.lat, lon: p.lon };
	} catch {
		/* como si no se supiera */
	}
	return home;
}

export function setHere(lat: number, lon: number): Place {
	const p = placeAt({ lat, lon }, config.weatherPlaces);
	setSetting(KEY, JSON.stringify({ name: p.name, lat: p.lat, lon: p.lon, at: Date.now() }));
	return p;
}

export const forgetHere = () => setSetting(KEY, '');
