// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// De unas coordenadas a un sitio con nombre, sin preguntar a nadie de fuera.
// Aquí no se guarda nada: solo se calcula (ver whereami.ts).

export type Place = { name: string; lat: number; lon: number };

/** Sitios con nombre: [nombre, latitud, longitud]. */
const TOWNS: Place[] = (
	[
		// Madrid
		['Madrid', 40.417, -3.704], ['Alcobendas', 40.547, -3.642], ['Alcorcón', 40.346, -3.825], ['San Sebastián de los Reyes', 40.555, -3.622],
		['Móstoles', 40.322, -3.865], ['Leganés', 40.328, -3.764], ['Fuenlabrada', 40.284, -3.794],
		['Getafe', 40.305, -3.731], ['Parla', 40.237, -3.774], ['Pozuelo de Alarcón', 40.435, -3.814], ['Boadilla del Monte', 40.406, -3.876],
		['Majadahonda', 40.473, -3.872], ['Las Rozas', 40.493, -3.874], ['Collado Villalba', 40.633, -4.004], ['Navalcarnero', 40.289, -4.012],
		['Tres Cantos', 40.601, -3.708], ['Colmenar Viejo', 40.659, -3.766], ['Torrejón de Ardoz', 40.459, -3.48], ['Alcalá de Henares', 40.482, -3.364],
		['Arganda del Rey', 40.301, -3.438], ['Aranjuez', 40.031, -3.603], ['Buitrago del Lozoya', 40.991, -3.635],
		// Capitales de provincia y ciudades grandes
		['A Coruña', 43.362, -8.411], ['Albacete', 38.994, -1.858], ['Alicante', 38.345, -0.481], ['Almería', 36.834, -2.464],
		['Ávila', 40.656, -4.7], ['Badajoz', 38.879, -6.97], ['Barcelona', 41.387, 2.17], ['Bilbao', 43.263, -2.935],
		['Burgos', 42.344, -3.697], ['Cáceres', 39.475, -6.372], ['Cádiz', 36.527, -6.289], ['Cartagena', 37.605, -0.986],
		['Castellón', 39.986, -0.051], ['Ceuta', 35.889, -5.321], ['Ciudad Real', 38.985, -3.927], ['Córdoba', 37.888, -4.779],
		['Cuenca', 40.07, -2.137], ['Gijón', 43.532, -5.661], ['Girona', 41.979, 2.821], ['Granada', 37.177, -3.599],
		['Guadalajara', 40.633, -3.167], ['Huelva', 37.261, -6.945], ['Huesca', 42.136, -0.409], ['Jaén', 37.78, -3.785],
		['León', 42.599, -5.567], ['Lleida', 41.618, 0.62], ['Logroño', 42.465, -2.45], ['Lugo', 43.01, -7.556],
		['Málaga', 36.721, -4.421], ['Marbella', 36.51, -4.886], ['Melilla', 35.292, -2.938], ['Murcia', 37.992, -1.131],
		['Ourense', 42.336, -7.864], ['Oviedo', 43.362, -5.849], ['Palencia', 42.01, -4.529], ['Palma', 39.57, 2.65],
		['Las Palmas', 28.124, -15.43], ['Pamplona', 42.812, -1.646], ['Pontevedra', 42.431, -8.644], ['Salamanca', 40.965, -5.664],
		['San Sebastián', 43.318, -1.981], ['Santander', 43.462, -3.81], ['Santa Cruz de Tenerife', 28.464, -16.252], ['Santiago de Compostela', 42.878, -8.545], ['Segovia', 40.943, -4.109],
		['Sevilla', 37.389, -5.984], ['Soria', 41.764, -2.465], ['Tarragona', 41.119, 1.245], ['Teruel', 40.344, -1.107],
		['Toledo', 39.863, -4.027], ['Valencia', 39.47, -0.376], ['Valladolid', 41.652, -4.724], ['Vigo', 42.241, -8.721],
		['Vitoria', 42.847, -2.672], ['Zamora', 41.503, -5.745], ['Zaragoza', 41.649, -0.889]
	] as [string, number, number][]
).map(([name, lat, lon]) => ({ name, lat, lon }));

export function km(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
	const rad = Math.PI / 180;
	const h = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lon - a.lon) * rad) / 2) ** 2;
	return 12742 * Math.asin(Math.sqrt(h));
}

/** A menos de esto de casa, es casa (aunque el pueblo de al lado quede más cerca) */
const HOME_KM = 4;
/** Hasta aquí vale el tiempo del propio sitio; más lejos, el de tu zona (redondeada a unos 10 km) */
const TOWN_KM = 12;
const NEAR_KM = 60;

/** El sitio con nombre donde caen unas coordenadas. `mine[0]` es casa. */
export function placeAt(at: { lat: number; lon: number }, mine: Place[]): Place {
	const home = mine[0];
	if (home && km(at, home) <= HOME_KM) return home;
	let best: Place | null = null;
	let dist = Infinity;
	for (const p of [...mine, ...TOWNS]) {
		const d = km(at, p);
		if (d < dist) [best, dist] = [p, d];
	}
	if (best && dist <= TOWN_KM) return best;
	const zone = { lat: Math.round(at.lat * 10) / 10, lon: Math.round(at.lon * 10) / 10 };
	return { name: best && dist <= NEAR_KM ? `Cerca de ${best.name}` : 'Tu ubicación', ...zone };
}

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();

/** Un sitio por su nombre («santander», «getafe») */
export function placeNamed(name: string, mine: Place[]): Place | null {
	const q = norm(name);
	if (!q) return null;
	const all = [...mine, ...TOWNS];
	return all.find((p) => norm(p.name) === q) ?? all.find((p) => norm(p.name).includes(q)) ?? null;
}

const HOUR = 3_600_000;
/**
 * ¿Sigue valiendo la última ubicación? La web solo la sabe cuando la abres: si te vio en el trabajo
 * y no vuelves a abrirla, a las pocas horas lo normal es que estés en casa. De viaje, no.
 */
export function stillThere(p: Place & { at: number }, home: Place | undefined, now: number): boolean {
	const far = !home || km(p, home) > 50;
	return now - p.at < (far ? 48 : 3) * HOUR;
}
