// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Reglas de los viajes (TripVault): qué es hecho, en curso o planeado, qué cuenta en el año
// y dónde cae cada chincheta en el mapa. Sin red ni base de datos.
import { daysBetween } from './time.ts';

export type Place = { nombre: string; pais: string | null; lat: number; lng: number };
export type TripState = 'hecho' | 'en curso' | 'planeado';
export type Trip = {
	id: string;
	nombre: string;
	inicio: string | null;
	fin: string | null;
	estado: TripState;
	lugares: Place[];
	url: string | null;
};
export type YearSummary = { viajes: number; dias: number; planeados: number };

const ISO = /^\d{4}-\d{2}-\d{2}/;
const day = (v: unknown) => (typeof v === 'string' && ISO.test(v) ? v.slice(0, 10) : null);
const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const coord = (v: unknown, max: number) => {
	if (v === null || v === undefined || v === '') return null;
	const n = Number(v);
	return Number.isFinite(n) && Math.abs(n) <= max ? n : null;
};

/** Lo dicen las fechas. Sin fechas, es un plan que aún no tiene día. */
export function stateOf(inicio: string | null, fin: string | null, today: string): TripState {
	if (!inicio || inicio > today) return 'planeado';
	return (fin ?? inicio) < today ? 'hecho' : 'en curso';
}

/** Un viaje de la API, o null si no se entiende. Un sitio sin coordenadas buenas no lleva chincheta. */
export function toTrip(raw: unknown, today: string): Trip | null {
	if (!raw || typeof raw !== 'object') return null;
	const r = raw as Record<string, unknown>;
	if (r.id === null || r.id === undefined) return null;
	let inicio = day(r.inicio);
	let fin = day(r.fin);
	if (!inicio && fin) inicio = fin;
	if (inicio && fin && fin < inicio) fin = inicio;
	const lugares = (Array.isArray(r.lugares) ? r.lugares : []).flatMap((l: Record<string, unknown> | null): Place[] => {
		const lat = coord(l?.lat, 90);
		const lng = coord(l?.lng, 180);
		// (0, 0) es lo que se guarda cuando no se encontró el sitio
		if (lat === null || lng === null || (lat === 0 && lng === 0)) return [];
		return [{ nombre: text(l?.nombre) || text(r.nombre), pais: text(l?.pais) || null, lat, lng }];
	});
	const url = text(r.url);
	return {
		id: String(r.id),
		nombre: text(r.nombre) || 'Viaje sin nombre',
		inicio,
		fin: fin ?? inicio,
		estado: stateOf(inicio, fin, today),
		lugares,
		url: /^https?:\/\//.test(url) ? url : null
	};
}

export type NewTrip = { nombre: string; ubicacion: string | null; inicio: string; fin: string };

/** Lo que escribes en «Añadir viaje», o un error que se entiende. Sin fin, es un viaje de un día. */
export function parseNewTrip(b: Record<string, unknown>): NewTrip {
	const nombre = text(b.nombre);
	const ubicacion = text(b.ubicacion);
	if (!nombre) throw new Error('Ponle un nombre al viaje');
	if (nombre.length > 160 || ubicacion.length > 160) throw new Error('Demasiado largo: 160 letras como mucho');
	const real = (v: string | null) => v !== null && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().startsWith(v);
	const inicio = day(b.inicio);
	const fin = text(b.fin) ? day(b.fin) : inicio;
	if (!real(inicio) || !real(fin)) throw new Error('Pon una fecha válida');
	if (fin! < inicio!) throw new Error('El viaje no puede acabar antes de empezar');
	return { nombre, ubicacion: ubicacion || null, inicio: inicio!, fin: fin! };
}

/** Del más reciente al más antiguo; los que no tienen fecha, al final. */
export const byDateDesc = (a: Trip, b: Trip) => (b.inicio ?? '').localeCompare(a.inicio ?? '');

/** Los planeados, el más cercano primero y sin fecha al final. */
export const upcoming = (trips: Trip[]) =>
	trips.filter((t) => t.estado === 'planeado').sort((a, b) => (a.inicio ?? '9').localeCompare(b.inicio ?? '9'));

/** Un viaje cuenta en el año en que empieza (el de Nochevieja no sale en dos). */
export const yearOf = (t: Trip) => (t.inicio ? Number(t.inicio.slice(0, 4)) : null);

/** Años con viajes empezados, y siempre el actual. El más reciente, primero. */
export function years(trips: Trip[], today: string): number[] {
	const set = new Set([Number(today.slice(0, 4))]);
	for (const t of trips) if (t.estado !== 'planeado') set.add(yearOf(t)!);
	return [...set].sort((a, b) => b - a);
}

/** Lo ya viajado de un año (o de siempre, con null). Los días de un viaje en curso, hasta hoy. */
export function summarize(trips: Trip[], year: number | null, today: string): YearSummary {
	const inYear = trips.filter((t) => year === null || yearOf(t) === year);
	const done = inYear.filter((t) => t.estado !== 'planeado');
	const dias = done.reduce((n, t) => n + daysBetween(t.inicio!, t.fin! < today ? t.fin! : today) + 1, 0);
	return { viajes: done.length, dias, planeados: inYear.length - done.length };
}

// ---- El mapa (Mercator, mundo de 10.000 de ancho, como world-map.json) -------------------

export const WORLD = 10_000;

export function project(lat: number, lng: number): [number, number] {
	const f = (Math.max(-83, Math.min(83, lat)) * Math.PI) / 180;
	return [((lng + 180) / 360) * WORLD, WORLD / 2 - (WORLD * Math.log(Math.tan(Math.PI / 4 + f / 2))) / (2 * Math.PI)];
}

export type View = { x: number; y: number; k: number };

/** La vista que encuadra esos puntos: centro y píxeles por unidad. Sin puntos, el mundo habitado. */
export function fit(points: [number, number][], w: number, h: number, pad = 44): View {
	const min = w / WORLD;
	if (!points.length) return { x: WORLD / 2, y: 4300, k: min };
	const xs = points.map((p) => p[0]);
	const ys = points.map((p) => p[1]);
	const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
	// Con un solo sitio, que se vea su región y no un trozo de tierra sin referencias
	const k = Math.min((w - pad * 2) / Math.max(x1 - x0, 260), (h - pad * 2) / Math.max(y1 - y0, 180));
	return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, k: Math.max(min, k) };
}

export type Country = { id: string; rings: [number, number][][] };

/** Lee un trazado de world-map.json: «M x y l dx dy … z». */
export function parsePath(d: string): [number, number][][] {
	return d
		.split('z')
		.filter(Boolean)
		.map((s) => {
			const n = s.match(/-?\d+/g)!.map(Number);
			let [x, y] = n;
			const ring: [number, number][] = [[x, y]];
			for (let i = 2; i < n.length; i += 2) ring.push([(x += n[i]), (y += n[i + 1])]);
			return ring;
		});
}

function inside(rings: [number, number][][], x: number, y: number): boolean {
	let c = false;
	for (const r of rings)
		for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
			const [xi, yi] = r[i];
			const [xj, yj] = r[j];
			if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
		}
	return c;
}

/** El país de un punto. En la costa el mapa va simplificado: vale el más cercano, a menos de unos 40 km. */
export function countryAt(countries: Country[], x: number, y: number): string | null {
	for (const c of countries) if (inside(c.rings, x, y)) return c.id;
	let best: string | null = null;
	let dist = 10 ** 2;
	for (const c of countries)
		for (const r of c.rings)
			for (const [a, b] of r) {
				const q = (a - x) ** 2 + (b - y) ** 2;
				if (q < dist) [best, dist] = [c.id, q];
			}
	return best;
}
