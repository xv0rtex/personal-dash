// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Open-Meteo: sin API key.
import { config, DEMO, DEMO_PORT } from '../config';
import { cached, fetchJson } from '../cache';
import { placeNamed } from '../places';
import { here } from '../whereami';

// En la demo, el tiempo también es de ejemplo (así no depende de internet)
const METEO = DEMO ? `http://127.0.0.1:${DEMO_PORT}/meteo` : 'https://api.open-meteo.com';

export type Weather = {
	place: string;
	temp: number;
	code: number;
	label: string;
	icon: 'sun' | 'cloud-sun' | 'cloud' | 'fog' | 'rain' | 'snow' | 'storm';
	max: number;
	min: number;
	rainProb: number;
	isDay: boolean;
};

const CODES: Record<number, [string, Weather['icon']]> = {
	0: ['despejado', 'sun'],
	1: ['casi despejado', 'cloud-sun'],
	2: ['nubes y claros', 'cloud-sun'],
	3: ['nublado', 'cloud'],
	45: ['niebla', 'fog'],
	48: ['niebla', 'fog'],
	51: ['llovizna', 'rain'],
	53: ['llovizna', 'rain'],
	55: ['llovizna', 'rain'],
	61: ['lluvia débil', 'rain'],
	63: ['lluvia', 'rain'],
	65: ['lluvia fuerte', 'rain'],
	71: ['nieve', 'snow'],
	73: ['nieve', 'snow'],
	75: ['nieve', 'snow'],
	80: ['chubascos', 'rain'],
	81: ['chubascos', 'rain'],
	82: ['chubascos fuertes', 'rain'],
	95: ['tormenta', 'storm'],
	96: ['tormenta', 'storm'],
	99: ['tormenta', 'storm']
};

/** El tiempo de ahora donde estás (o en casa, si no se sabe) */
export async function weather(): Promise<Weather[]> {
	const spot = here();
	if (!spot) throw new Error('No hay lugares configurados para el tiempo (WEATHER_PLACES)');
	return cached(`weather:${spot.name}:${spot.lat},${spot.lon}`, 20 * 60_000, async () =>
		Promise.all(
			[spot].map(async (p) => {
				const params = new URLSearchParams({
					latitude: String(p.lat),
					longitude: String(p.lon),
					current: 'temperature_2m,weather_code,is_day',
					daily: 'temperature_2m_max,temperature_2m_min,precipitation_probability_max',
					timezone: 'Europe/Madrid',
					forecast_days: '1'
				});
				const r = await fetchJson<{
					current: { temperature_2m: number; weather_code: number; is_day: number };
					daily: {
						temperature_2m_max: number[];
						temperature_2m_min: number[];
						precipitation_probability_max: (number | null)[];
					};
				}>(`${METEO}/v1/forecast?${params}`);
				const [label, icon] = CODES[r.current.weather_code] ?? ['—', 'cloud'];
				return {
					place: p.name,
					temp: Math.round(r.current.temperature_2m),
					code: r.current.weather_code,
					label,
					icon,
					max: Math.round(r.daily.temperature_2m_max[0]),
					min: Math.round(r.daily.temperature_2m_min[0]),
					rainProb: r.daily.precipitation_probability_max[0] ?? 0,
					isDay: r.current.is_day === 1
				};
			})
		)
	);
}

// ---- Previsión (para el asistente: «¿me llevo paraguas?», «¿qué tiempo hace el sábado?») ----

export type DayForecast = {
	date: string;
	label: string;
	max: number;
	min: number;
	rainProb: number;
	rainMm: number;
	/** Horas con más de un 40 % de probabilidad de lluvia, agrupadas («15-19 h») */
	rainHours: string[];
	windMax: number;
};

const hourRanges = (hours: number[]) => {
	const out: string[] = [];
	let start: number | null = null;
	for (let h = 0; h <= 24; h++) {
		const on = hours.includes(h);
		if (on && start === null) start = h;
		if (!on && start !== null) {
			out.push(h - 1 === start ? `${start} h` : `${start}-${h} h`);
			start = null;
		}
	}
	return out;
};

export async function forecast(days = 3, place?: string): Promise<{ place: string; days: DayForecast[] }> {
	const n = Math.max(1, Math.min(7, Math.round(days)));
	const p = (place && placeNamed(place, config.weatherPlaces)) || here();
	if (!p) throw new Error('No hay lugares configurados para el tiempo (WEATHER_PLACES)');
	return cached(`forecast:${p.name}:${p.lat},${p.lon}:${n}`, 30 * 60_000, async () => {
		const params = new URLSearchParams({
			latitude: String(p.lat),
			longitude: String(p.lon),
			daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum,wind_speed_10m_max',
			hourly: 'precipitation_probability',
			timezone: 'Europe/Madrid',
			forecast_days: String(n)
		});
		const r = await fetchJson<{
			daily: {
				time: string[];
				weather_code: number[];
				temperature_2m_max: number[];
				temperature_2m_min: number[];
				precipitation_probability_max: (number | null)[];
				precipitation_sum: (number | null)[];
				wind_speed_10m_max: (number | null)[];
			};
			hourly: { time: string[]; precipitation_probability: (number | null)[] };
		}>(`${METEO}/v1/forecast?${params}`);
		return {
			place: p.name,
			days: r.daily.time.map((date, i) => {
				const wet = r.hourly.time
					.map((t, k) => ({ t, p: r.hourly.precipitation_probability[k] ?? 0 }))
					.filter((x) => x.t.startsWith(date) && x.p >= 40)
					.map((x) => Number(x.t.slice(11, 13)));
				return {
					date,
					label: (CODES[r.daily.weather_code[i]] ?? ['—'])[0],
					max: Math.round(r.daily.temperature_2m_max[i]),
					min: Math.round(r.daily.temperature_2m_min[i]),
					rainProb: r.daily.precipitation_probability_max[i] ?? 0,
					rainMm: Math.round((r.daily.precipitation_sum[i] ?? 0) * 10) / 10,
					rainHours: hourRanges(wet),
					windMax: Math.round(r.daily.wind_speed_10m_max[i] ?? 0)
				};
			})
		};
	});
}
