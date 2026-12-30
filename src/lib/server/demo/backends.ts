// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Modo demo: servicios de mentira (Google Calendar, Home Assistant, Proxmox y la web de gastos)
// en un servidor HTTP local, para que el dashboard enseñe datos de ejemplo sin conectar nada.
// Solo lectura: lo que intente cambiar algo recibe un 403.
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { deflateSync } from 'node:zlib';

import { addDays, localISO, localParts, weekdayOf } from '#lib/time.ts';

const pad = (n: number) => String(n).padStart(2, '0');
const TZ = () => process.env.TZ || 'Europe/Madrid';
/** El día de hoy (más o menos n) en la zona horaria del dashboard, como YYYY-MM-DD */
const dayStr = (offset: number) => addDays(localParts().date, offset);
/** El instante de esa fecha y hora, con su desfase («+01:00»), como lo da Google: la hora se lee tal cual */
const at = localISO;
const day = dayStr;

// ---- Google Calendar ---------------------------------------------------------------------
type GEvent = { id: string; status: 'confirmed'; summary: string; location?: string; description?: string; start: { dateTime?: string; date?: string }; end: { dateTime?: string; date?: string } };
const CALS = [
	{ id: 'primary', summary: 'Personal', primary: true, accessRole: 'owner', backgroundColor: '#2f3bd9' },
	{ id: 'trabajo@demo', summary: 'Trabajo', accessRole: 'owner', backgroundColor: '#d2401f' },
	{ id: 'clases@demo', summary: 'Clases', accessRole: 'owner', backgroundColor: '#1f9d55' },
	{ id: 'uni@demo', summary: 'Entregas y exámenes', accessRole: 'owner', backgroundColor: '#b8860b' }
];

function events(cal: string, from: string, to: string): GEvent[] {
	const out: GEvent[] = [];
	const today = dayStr(0);
	const timed = (d: string, s: string, a: string, b: string, extra: Partial<GEvent> = {}) =>
		out.push({ id: `${cal.slice(0, 3)}-${d}-${a.replace(':', '')}`, status: 'confirmed', summary: s, start: { dateTime: at(d, a) }, end: { dateTime: at(d, b) }, ...extra });
	const allDay = (d: string, s: string) => out.push({ id: `${cal.slice(0, 3)}-${d}-d`, status: 'confirmed', summary: s, start: { date: d }, end: { date: addDays(d, 1) } });
	for (let d = from; d < to; d = addDays(d, 1)) {
		const wd = weekdayOf(d); // 0 lunes … 6 domingo
		const n = Math.round((Date.parse(d) - Date.parse(today)) / 86_400_000);
		if (cal === 'trabajo@demo') {
			if (wd === 0 || wd === 3) timed(d, 'Turno en la librería', '10:00', '14:00');
			if (wd === 1) timed(d, 'Reunión de equipo', '10:00', '10:45');
			if (wd === 4) timed(d, 'Pedidos y escaparate', '09:30', '12:30');
			if (wd === 2) timed(d, 'Club de lectura', '18:30', '20:00', { location: 'Sala de actos' });
		} else if (cal === 'clases@demo') {
			if (wd === 1 || wd === 2) timed(d, 'Ecología', '11:00', '13:00', { location: 'Aula 12' });
			if (wd === 0 || wd === 3) timed(d, 'Estadística', '15:00', '16:30', { location: 'Aula 4' });
			if (wd === 2) timed(d, 'Prácticas de laboratorio', '15:00', '16:30', { location: 'Laboratorio 2' });
		} else if (cal === 'uni@demo') {
			if (n === 9) timed(d, 'Examen de Estadística', '09:00', '11:00', { location: 'Aula magna' });
			if (n === 24) allDay(d, 'Parcial de Geología');
		} else {
			if (wd === 1 || wd === 4) timed(d, 'Fuerza', '08:15', '09:00');
			if (n === 0) timed(d, 'Peluquería', '17:00', '17:45', { location: 'Calle de Alfonso I 20, Zaragoza' });
			if (n === 1) timed(d, 'Café con Sara', '18:30', '19:30', { location: 'Plaza de los Sitios, Zaragoza' });
			if (n === 2) timed(d, 'Dentista', '17:15', '18:00', { location: 'Paseo de la Independencia 24, Zaragoza' });
			if (n === 4) allDay(d, 'Cumpleaños de mamá');
			if (n === 5) timed(d, 'Ensayo con el grupo', '20:15', '21:45');
			if (n === 6) timed(d, 'Concierto', '20:30', '23:00', { location: 'Teatro de las Esquinas, Zaragoza' });
			if (n === 8) timed(d, 'Revisión de la bici', '17:00', '17:30');
			if (n === 10) timed(d, 'Cine con Pablo', '20:15', '22:30');
			if (n === 12) allDay(d, 'Escapada a Granada');
			if (n === -2) timed(d, 'Comida con Dani', '14:00', '15:00');
			if (n === -4) timed(d, 'Cena de cumpleaños de Dani', '21:30', '23:30');
			if (wd === 4) timed(d, 'Cena con Lucía y Pablo', '21:00', '23:00', { location: 'Calle de Don Jaime I 15, Zaragoza' });
			if (wd === 5) timed(d, 'Mercadillo de libros', '11:00', '13:00');
			if (wd === 6) timed(d, 'Comida en casa de mis padres', '14:00', '17:00');
		}
	}
	return out;
}

function google(path: string, q: URLSearchParams, method: string): [number, unknown] {
	if (path === '/token') return [200, { access_token: 'demo', expires_in: 3600 }];
	if (path.endsWith('/users/me/calendarList')) return [200, { items: CALS }];
	const m = path.match(/\/calendars\/([^/]+)\/events(?:\/([^/]+))?$/);
	if (!m) return [404, { error: { message: 'no existe' } }];
	if (method !== 'GET') return [403, { error: { message: 'Esto es una demo: el calendario es de solo lectura' } }];
	const cal = decodeURIComponent(m[1]);
	if (!CALS.some((c) => c.id === cal)) return [404, { error: { message: 'calendario' } }];
	const tMin = q.get('timeMin') ? new Date(q.get('timeMin')!).getTime() : Date.now() - 30 * 86_400_000;
	const tMax = q.get('timeMax') ? new Date(q.get('timeMax')!).getTime() : Date.now() + 60 * 86_400_000;
	const from = addDays(localParts(new Date(tMin)).date, -1);
	const to = addDays(localParts(new Date(tMax)).date, 1);
	const items = events(cal, from, to).filter((e) => {
		const s0 = new Date(e.start.dateTime ?? `${e.start.date}T00:00:00Z`).getTime();
		const s1 = new Date(e.end.dateTime ?? `${e.end.date}T00:00:00Z`).getTime();
		return s1 > tMin && s0 < tMax;
	});
	if (m[2]) {
		const e = items.find((x) => x.id === m[2]);
		return e ? [200, e] : [404, { error: { message: 'evento' } }];
	}
	return [200, { items }];
}

// ---- Home Assistant ----------------------------------------------------------------------
const ENTS: [string, string, string, Record<string, unknown>?][] = [
	['light.salon', 'on', 'Salón'],
	['light.dormitorio', 'off', 'Dormitorio'],
	['light.escritorio', 'on', 'Escritorio'],
	['switch.cafetera', 'off', 'Cafetera'],
	['sensor.temperatura_salon', '21.4', 'Temperatura salón', { unit_of_measurement: '°C' }],
	['sensor.humedad_salon', '46', 'Humedad salón', { unit_of_measurement: '%' }],
	['scene.salir_de_casa', 'scening', 'Salir de casa']
];
function ha(path: string, method: string): [number, unknown] {
	if (path === '/api/' || path === '/api') return [200, { message: 'API running.' }];
	if (path === '/api/states')
		return [200, ENTS.map(([entity_id, state, friendly_name, extra]) => ({ entity_id, state, attributes: { friendly_name, ...extra }, last_changed: new Date(Date.now() - 3_600_000).toISOString() }))];
	if (path.startsWith('/api/states/')) {
		const e = ENTS.find((x) => x[0] === path.slice(12));
		return e ? [200, { entity_id: e[0], state: e[1], attributes: { friendly_name: e[2], ...e[3] } }] : [404, {}];
	}
	if (path === '/api/services') return [200, [{ domain: 'light', services: { turn_on: {}, turn_off: {} } }]];
	if (method !== 'GET') return [403, { message: 'Esto es una demo: la casa es de solo lectura' }];
	return [404, {}];
}

// ---- Proxmox -----------------------------------------------------------------------------
const G = 2 ** 30;
function pve(path: string): [number, unknown] {
	if (path.startsWith('/api2/json/cluster/resources')) {
		const res: Record<string, unknown>[] = [
			{ id: 'node/pve', type: 'node', node: 'pve', status: 'online', cpu: 0.07, maxcpu: 8, mem: 9.2 * G, maxmem: 32 * G, disk: 61 * G, maxdisk: 232 * G, uptime: 41 * 86_400 },
			{ id: 'storage/pve/local', type: 'storage', node: 'pve', storage: 'local', status: 'available', disk: 61 * G, maxdisk: 232 * G },
			{ id: 'storage/pve/tank', type: 'storage', node: 'pve', storage: 'tank', status: 'available', disk: 2.6 * 1024 * G, maxdisk: 3.6 * 1024 * G }
		];
		['home-assistant', 'dash', 'jellyfin', 'nextcloud', 'pihole', 'immich', 'gitea', 'backups'].forEach((name, i) =>
			res.push({ id: `lxc/${100 + i}`, type: i === 0 ? 'qemu' : 'lxc', node: 'pve', vmid: 100 + i, name, status: i === 7 ? 'stopped' : 'running', cpu: i === 2 ? 0.21 : 0.01, maxcpu: 2, mem: (0.4 + i * 0.15) * G, maxmem: 2 * G, uptime: i === 7 ? 0 : 12 * 86_400 })
		);
		return [200, { data: res }];
	}
	if (path.startsWith('/api2/json/')) return [200, { data: {} }];
	return [404, {}];
}

// ---- Web de gastos -----------------------------------------------------------------------
function gastos(path: string, q: URLSearchParams): [number, unknown] {
	const movs: Record<string, unknown>[] = [];
	let id = 1;
	const add = (f: string, c: number, a: string, cat: string, cu: string, ing = false, sub: string | null = null) =>
		movs.push({ id: id++, cantidad: c, ingreso: ing, asunto: a, fecha: f, mesAsignado: +f.slice(5, 7), anioAsignado: +f.slice(0, 4), categoriaId: 1, categoriaNombre: cat, subcategoriaId: null, subcategoriaNombre: sub, cuentaId: 1, cuentaNombre: cu });
	const now = new Date();
	for (let back = 6; back >= 0; back--) {
		const d = new Date(now.getFullYear(), now.getMonth() - back, 1);
		const m = `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
		const last = back === 0 ? now.getDate() : 28;
		const on = (n: number) => `${m}-${pad(Math.min(n, last))}`;
		const k = 1 + ((d.getMonth() * 7) % 5) / 20; // algo de variación entre meses
		add(on(1), 940, 'Nómina', 'Ingresos', 'Cuenta corriente', true);
		add(on(2), 310, 'Alquiler', 'Casa', 'Cuenta corriente');
		add(on(3), Math.round(23 * k * 100) / 100, 'Luz y gas', 'Casa', 'Cuenta corriente', false, 'Suministros');
		add(on(4), 18.5, 'Fibra y móvil', 'Casa', 'Cuenta corriente', false, 'Suministros');
		add(on(5), Math.round(86 * k * 100) / 100, 'Supermercado', 'Comida', 'Tarjeta', false, 'Súper');
		add(on(9), Math.round(48 * k * 100) / 100, 'Supermercado', 'Comida', 'Tarjeta', false, 'Súper');
		add(on(12), Math.round(34 * k * 100) / 100, 'Cena fuera', 'Comida', 'Tarjeta', false, 'Restaurantes');
		add(on(6), 10.99, 'Música', 'Suscripciones', 'Tarjeta');
		add(on(6), 13.99, 'Series', 'Suscripciones', 'Tarjeta');
		add(on(8), 21.8, 'Abono transporte', 'Transporte', 'Tarjeta');
		add(on(10), Math.round(17 * k * 100) / 100, 'Apuntes y material', 'Estudios', 'Tarjeta');
		add(on(11), 35, 'Gimnasio', 'Salud', 'Cuenta corriente');
		add(on(13), Math.round(27 * k * 100) / 100, 'Cine y cañas', 'Ocio', 'Tarjeta');
		if (back % 2 === 0) add(on(7), 59.9, 'Zapatillas', 'Ropa', 'Tarjeta');
	}
	if (path === '/api/movimientos') {
		const mes = q.get('mes');
		const anio = q.get('anio');
		const l = movs.filter((m) => (!mes || m.mesAsignado == mes) && (!anio || m.anioAsignado == anio));
		return [200, { movimientos: l, balanceTotal: 0, totalIngresos: 0, totalGastos: 0 }];
	}
	if (path === '/api/objetivos')
		return [
			200,
			{
				presupuestos: [
					{ id: 1, categoriaId: 1, subcategoriaId: null, etiqueta: 'Comida', categoriaNombre: 'Comida', subcategoriaNombre: null, concepto: null, limite: 320, gastado: 168, restante: 152, porcentaje: 52, excedido: false },
					{ id: 2, categoriaId: 2, subcategoriaId: null, etiqueta: 'Ocio', categoriaNombre: 'Ocio', subcategoriaNombre: null, concepto: null, limite: 80, gastado: 27, restante: 53, porcentaje: 34, excedido: false }
				],
				objetivos: []
			}
		];
	if (path === '/api/cuentas')
		return [200, [{ id: 1, nombre: 'Cuenta corriente', tipo: 'CORRIENTE', saldoActual: 1460.5, activa: true, ultimosDigitos: '0000' }, { id: 2, nombre: 'Tarjeta', tipo: 'TARJETA', saldoActual: 185, activa: true, ultimosDigitos: null }]];
	if (path === '/api/recurrentes')
		return [200, [{ id: 1, cantidad: 310, ingreso: false, asunto: 'Alquiler', fechaInicio: '2026-01-02', frecuencia: 'mes', fechaFin: null, activo: true, ultimaFechaEjecutada: null, categoriaNombre: 'Casa', cuentaNombre: 'Cuenta corriente' }, { id: 2, cantidad: 10.99, ingreso: false, asunto: 'Música', fechaInicio: '2026-01-06', frecuencia: 'mes', fechaFin: null, activo: true, ultimaFechaEjecutada: null, categoriaNombre: 'Suscripciones', cuentaNombre: 'Tarjeta' }]];
	if (path === '/api/perfil') return [200, { moneda: 'EUR' }];
	return [404, {}];
}

// ---- TMDB (pelis) ------------------------------------------------------------------------
const FILMS: [string, string, number, string, number][] = [
	['Dune', 'Dune', 2021, 'Denis Villeneuve', 155],
	['Dune: Parte dos', 'Dune: Part Two', 2024, 'Denis Villeneuve', 167],
	['Dune', 'Dune', 1984, 'David Lynch', 137],
	['La llegada', 'Arrival', 2016, 'Denis Villeneuve', 116],
	['Vidas pasadas', 'Past Lives', 2023, 'Celine Song', 106],
	['Matrix', 'The Matrix', 1999, 'Lana Wachowski, Lilly Wachowski', 136]
];
const SHOWS: [string, number, string][] = [
	['Severance', 2022, 'Dan Erickson'],
	['The Bear', 2022, 'Christopher Storer'],
	['Chernobyl', 2019, 'Craig Mazin'],
	['Dune: La profecía', 2024, 'Diane Ademu-John'],
	['La casa de papel', 2017, 'Álex Pina']
];
function tmdb(path: string, q: URLSearchParams): [number, unknown] {
	const s = (q.get('query') ?? '').toLowerCase();
	const tv = SHOWS.flatMap((x, id) => (x[0].toLowerCase().includes(s) ? [{ id, media_type: 'tv' }] : []));
	const movies = FILMS.flatMap((f, id) => (`${f[0]} ${f[1]}`.toLowerCase().includes(s) ? [{ id, media_type: 'movie' }] : []));
	if (path === '/search/multi') return [200, { results: [...movies, ...tv] }];
	if (path === '/search/tv') return [200, { results: tv }];
	const show = SHOWS[Number(path.match(/^\/tv\/(\d+)$/)?.[1] ?? NaN)];
	if (show) return [200, { id: SHOWS.indexOf(show), name: show[0], original_name: show[0], first_air_date: `${show[1]}-01-01`, created_by: [{ name: show[2] }] }];
	if (path === '/search/movie') return [200, { results: movies }];
	const id = Number(path.match(/^\/movie\/(\d+)$/)?.[1] ?? NaN);
	const f = FILMS[id];
	return f ? [200, { id, title: f[0], original_title: f[1], release_date: `${f[2]}-01-01`, runtime: f[4], credits: { crew: f[3].split(', ').map((name) => ({ job: 'Director', name })) } }] : [404, {}];
}

// ---- Apple Books (portadas de libros) ----------------------------------------------------
const BOOKS: [string, string][] = [
	['Dune (Las crónicas de Dune 1)', 'Frank Herbert'],
	['El mesías de Dune', 'Frank Herbert'],
	['Hijos de Dune', 'Frank Herbert'],
	['Dune', 'Frank Herbert'],
	['El infinito en un junco', 'Irene Vallejo'],
	['El nombre de la rosa', 'Umberto Eco'],
	['Los pilares de la Tierra', 'Ken Follett'],
	['Nada', 'Carmen Laforet'],
	['Proyecto Hail Mary', 'Andy Weir'],
	['Klara y el Sol', 'Kazuo Ishiguro'],
	['El problema de los tres cuerpos', 'Cixin Liu'],
	['Sapiens. De animales a dioses', 'Yuval Noah Harari']
];
function books(path: string, q: URLSearchParams): [number, unknown] {
	if (path !== '/search') return [404, {}];
	const words = (q.get('term') ?? '').toLowerCase().split(' ');
	return [200, { results: BOOKS.flatMap(([trackName, artistName], i) => (words.every((w) => `${trackName} ${artistName}`.toLowerCase().includes(w)) ? [{ trackName, artistName, artworkUrl100: `https://is1-ssl.mzstatic.com/image/thumb/Demo/v4/${i}/x.jpg/100x100bb.jpg` }] : [])) }];
}

// ---- TripVault (viajes) ------------------------------------------------------------------
function tripvault(path: string): [number, unknown] {
	if (path !== '/api/v1/viajes') return [404, {}];
	const v = (id: number, nombre: string, from: number | null, days: number, lugares: [string, string, number, number][]) => ({
		id,
		nombre,
		inicio: from === null ? null : dayStr(from),
		fin: from === null ? null : dayStr(from + days - 1),
		url: `https://example.com/viajes/${id}`,
		lugares: lugares.map(([n, pais, lat, lng]) => ({ nombre: n, pais, lat, lng }))
	});
	return [
		200,
		{
			viajes: [
				v(1, 'Escocia', -130, 8, [['Edimburgo', 'Reino Unido', 55.95, -3.19], ['Inverness', 'Reino Unido', 57.48, -4.22]]),
				v(2, 'Girona', -45, 3, [['Girona', 'España', 41.98, 2.82]]),
				v(3, 'Teruel', -9, 2, [['Teruel', 'España', 40.34, -1.11]]),
				v(4, 'Viena', -420, 5, [['Viena', 'Austria', 48.21, 16.37]]),
				v(5, 'Granada', 12, 3, [['Granada', 'España', 37.18, -3.6]]),
				v(6, 'Praga en primavera', 95, 4, [['Praga', 'Chequia', 50.08, 14.43]]),
				v(7, 'Noruega', 230, 8, [['Bergen', 'Noruega', 60.39, 5.32]]),
				v(8, 'Perú', null, 0, [['Cuzco', 'Perú', -13.53, -71.97]])
			]
		}
	];
}

// ---- El tiempo (Open-Meteo) --------------------------------------------------------------
function meteo(): [number, unknown] {
	const days = Array.from({ length: 7 }, (_, i) => dayStr(i));
	const code = [1, 2, 3, 61, 2, 0, 1];
	const hours = days.flatMap((d) => Array.from({ length: 24 }, (_, h) => `${d}T${pad(h)}:00`));
	return [
		200,
		{
			current: { temperature_2m: 14.2, weather_code: 2, is_day: new Date().getHours() >= 8 && new Date().getHours() < 19 ? 1 : 0 },
			daily: {
				time: days,
				weather_code: code,
				temperature_2m_max: [16, 17, 15, 12, 14, 18, 17],
				temperature_2m_min: [7, 8, 9, 8, 6, 7, 8],
				precipitation_probability_max: [5, 10, 30, 85, 20, 0, 5],
				precipitation_sum: [0, 0, 0.4, 7.2, 0.1, 0, 0],
				wind_speed_10m_max: [12, 9, 18, 26, 14, 8, 10]
			},
			hourly: { time: hours, precipitation_probability: hours.map((_, k) => (Math.floor(k / 24) === 3 && k % 24 > 9 && k % 24 < 18 ? 80 : 5)) }
		}
	];
}

// ---- Noticias (RSS) ----------------------------------------------------------------------
// [titular, entradilla]; las primeras de cada fuente llevan foto (un degradado generado aquí)
const NEWS: Record<string, [string, string][]> = {
	actualidad: [
		['La ciudad estrena un parque lineal de seis kilómetros junto al río', 'El nuevo paseo une cinco barrios, con carril bici, huertos vecinales y una biblioteca al aire libre que abrirá en primavera.'],
		['Una borrasca deja lluvias en el norte y nieve en la montaña', 'El tiempo mejora a partir del domingo, con más sol y temperaturas suaves para la época.'],
		['Las librerías de barrio cierran su mejor año en una década', 'Los clubes de lectura y las tardes de autor llenan las tiendas pequeñas.'],
		['El tranvía amplía su horario los fines de semana', 'Tres líneas funcionarán hasta las 2.30 los viernes y sábados.'],
		['El equipo local gana la final en la última jugada', 'Un gol en el descuento decidió un partido igualado de principio a fin.'],
		['Un pueblo de montaña recupera su cine de verano', 'Los vecinos han restaurado el proyector original, parado desde hacía treinta años.'],
		['Los museos abrirán gratis los domingos por la tarde', 'La medida empieza en febrero en una veintena de centros.'],
		['Vuelven los trenes nocturnos a la costa', 'Habrá dos salidas por semana y vagones para llevar la bici.']
	],
	tecnologia: [
		['Así funcionan los nuevos chips de 2 nanómetros que llegan en 2027', 'Los fabricantes prometen hasta un 30 % menos de consumo con el mismo rendimiento gracias a los transistores de puerta envolvente.'],
		['Un grupo de voluntarios mantiene vivo el software que usa media internet', 'Tres personas revisan cada cambio de una biblioteca de la que dependen millones de servidores.'],
		['Las baterías de estado sólido dan el salto a la producción en serie', 'Los primeros coches con estas baterías llegarán en 2027 con más de 800 km de autonomía.'],
		['Qué cambia con la nueva versión del estándar wifi', 'Menos latencia, mejor reparto entre dispositivos y más alcance en casas con varias plantas.'],
		['Guía para montar tu propio servidor en casa sin gastar de más', 'Un miniPC de segunda mano, Proxmox y algo de paciencia bastan para empezar.'],
		['Los móviles plegables bajan de precio', 'La tercera generación cuesta casi la mitad que la primera.']
	],
	ciber: [
		['Una campaña de phishing se hace pasar por una empresa de paquetería', 'Los correos llevan a una web clonada que pide los datos de la tarjeta para entregar un envío. Lo mejor es no abrir los enlaces.'],
		['Parchean una vulnerabilidad crítica en un popular gestor de contraseñas', 'El fallo permitía leer la bóveda en memoria con acceso local. La actualización ya está disponible.'],
		['Cinco ajustes que evitan la mayoría de los ataques en casa', 'Actualizar el router, separar los aparatos conectados y usar passkeys cubre casi todo.'],
		['Cómo saber si tu router forma parte de una botnet', 'Tráfico raro de madrugada, el panel lento y DNS cambiados son las señales más habituales.'],
		['Copias de seguridad: la regla del 3-2-1, explicada', 'Tres copias, en dos soportes distintos y una fuera de casa.']
	]
};
const xml = (s: string) => s.replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' })[c]!);
const PALETTES = [
	['#1d3557', '#457b9d'], ['#6b2737', '#e07a5f'], ['#2a4d3a', '#8ab17d'], ['#3d348b', '#7678ed'],
	['#5c4033', '#d4a373'], ['#264653', '#2a9d8f'], ['#7f5539', '#ddb892'], ['#22223b', '#9a8c98']
];
function rss(name: string): string {
	const list = NEWS[name] ?? NEWS.actualidad;
	const base = `http://127.0.0.1:${process.env.DEMO_PORT || 3999}`;
	const items = list
		.map(([t, d], i) => {
			const img = i < 4 ? `<media:content url="${base}/img/${name}-${i}.png" medium="image" width="960" height="600"/>` : '';
			return `<item><title>${xml(t)}</title><link>https://example.com/${name}/${i + 1}</link><guid>demo-${name}-${i}</guid><pubDate>${new Date(Date.now() - (i * 95 + 20 + name.length * 7) * 60_000).toUTCString()}</pubDate><description>${xml(d)}</description>${img}</item>`;
		})
		.join('');
	return `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/"><channel><title>${name}</title><link>https://example.com</link><description>demo</description>${items}</channel></rss>`;
}

/** Una «foto» de ejemplo: PNG con un degradado y unas formas, distinto para cada noticia */
function demoPng(key: string): Buffer {
	const W = 480, H = 300;
	let h = 0;
	for (const c of key) h = (h * 31 + c.charCodeAt(0)) >>> 0;
	const [a, b] = PALETTES[h % PALETTES.length].map((x) => [1, 3, 5].map((k) => parseInt(x.slice(k, k + 2), 16)));
	const cx = 120 + (h % 240), cy = 80 + ((h >> 5) % 140), r = 50 + ((h >> 9) % 60);
	const raw = Buffer.alloc((W * 3 + 1) * H);
	for (let y = 0; y < H; y++) {
		raw[y * (W * 3 + 1)] = 0;
		for (let x = 0; x < W; x++) {
			const t = (x / W) * 0.6 + (y / H) * 0.4;
			const inCircle = (x - cx) ** 2 + (y - cy) ** 2 < r * r;
			const hill = y > H * 0.72 + Math.sin(x / 40 + h) * 18;
			const o = y * (W * 3 + 1) + 1 + x * 3;
			for (let k = 0; k < 3; k++) {
				let v = a[k] + (b[k] - a[k]) * t;
				if (inCircle) v = v * 0.4 + 255 * 0.6;
				if (hill) v *= 0.55;
				raw[o + k] = Math.max(0, Math.min(255, Math.round(v)));
			}
		}
	}
	const chunk = (type: string, data: Buffer) => {
		const len = Buffer.alloc(4);
		len.writeUInt32BE(data.length);
		const td = Buffer.concat([Buffer.from(type), data]);
		const crc = Buffer.alloc(4);
		crc.writeUInt32BE(crc32(td) >>> 0);
		return Buffer.concat([len, td, crc]);
	};
	const ihdr = Buffer.alloc(13);
	ihdr.writeUInt32BE(W, 0);
	ihdr.writeUInt32BE(H, 4);
	ihdr.set([8, 2, 0, 0, 0], 8);
	return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
function crc32(buf: Buffer): number {
	let c = ~0;
	for (const byte of buf) {
		c ^= byte;
		for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
	}
	return ~c;
}

// ---- disk-agent (temperaturas del servidor) ---------------------------------------------
function agent(path: string): [number, unknown] {
	if (path === '/sensors')
		return [
			200,
			{
				host: 'pve',
				cpu: { temp: 47, crit: 100, max: 80, label: 'Package id 0', chip: 'coretemp', cores: [0, 1, 2, 3].map((i) => ({ label: `Core ${i}`, temp: 44 + i })) },
				nvme: [{ label: 'nvme0n1', temp: 52 }],
				drives: [
					{ name: 'nvme0n1', model: 'Crucial P3 1TB', size: 1e12, transport: 'nvme', kind: 'nvme', temp: 52, warn: 82, crit: 85, standby: false,
						sensors: [{ label: 'Composite', temp: 52 }, { label: 'Sensor 1', temp: 52 }, { label: 'Sensor 2', temp: 61 }],
						health: { passed: true, critical_warning: 0, percentage_used: 38, media_errors: 0, warning_temp_min: 34, critical_temp_min: 0,
							written_bytes: 228e12, read_bytes: 164e12, power_on_hours: 14_600, available_spare: 100, spare_threshold: 10, unsafe_shutdowns: 21 },
						io: { read: 9e12, written: 15.6e12, uptime: 41 * 86_400, sources: [{ id: 'guest:105', dev: 'x', bytes: 6.2e12 }, { id: 'guest:102', dev: 'x', bytes: 1.9e12 }, { id: 'guest:103', dev: 'x', bytes: 0.8e12 }, { id: 'guest:100', dev: 'x', bytes: 0.5e12 }, { id: 'swap', dev: 'x', bytes: 0.2e12 }] } },
					{ name: 'sda', model: 'Toshiba N300 4TB', size: 4e12, transport: 'sata', kind: 'hdd', temp: 38, warn: null, crit: null, standby: false, sensors: [],
						health: { passed: true, reallocated: 0, pending: 0 },
						io: { read: 21e12, written: 2.9e12, uptime: 41 * 86_400, sources: [{ id: 'guest:102', dev: 'x', bytes: 2.1e12 }] } },
					{ name: 'sdb', model: 'Disco externo', size: 2e12, transport: 'usb', kind: 'hdd', temp: null, warn: null, crit: null, standby: true, sensors: [], health: null }
				],
				host_io: { since: Math.floor(Date.now() / 1000) - 41 * 86_400, units: [{ name: 'pvescheduler', bytes: 4.1e12 }, { name: 'pve-cluster', bytes: 310e9 }] },
				other: [{ chip: 'acpitz', label: 'temp1', temp: 28, crit: 105 }]
			}
		];
	if (path === '/disks') return [200, { disks: [] }];
	return [404, {}];
}

function handle(req: IncomingMessage, res: ServerResponse) {
	const u = new URL(req.url ?? '/', 'http://demo');
	const method = req.method ?? 'GET';
	const [, svc] = u.pathname.split('/');
	const path = decodeURIComponent(u.pathname.slice(svc.length + 1)) || '/';
	req.resume();
	req.on('end', () => {
		if (svc === 'rss') {
			res.writeHead(200, { 'content-type': 'application/rss+xml; charset=utf-8' });
			return res.end(rss(path.slice(1)));
		}
		if (svc === 'img') {
			res.writeHead(200, { 'content-type': 'image/png' });
			return res.end(demoPng(path));
		}
		let out: [number, unknown];
		try {
			out = svc === 'google' ? google(path, u.searchParams, method) : svc === 'ha' ? ha(path, method) : svc === 'pve' ? pve(path) : svc === 'gastos' ? gastos(path, u.searchParams) : svc === 'tripvault' ? tripvault(path) : svc === 'tmdb' ? tmdb(path, u.searchParams) : svc === 'libros' ? books(path, u.searchParams) : svc === 'openlibrary' ? [200, { docs: [] }] : svc === 'meteo' ? meteo() : svc === 'agent' ? agent(path) : [404, {}];
		} catch (e) {
			out = [500, { error: String(e) }];
		}
		res.writeHead(out[0], { 'content-type': 'application/json' });
		res.end(JSON.stringify(out[1]));
	});
}

const g = globalThis as unknown as { __vidaDemoBackends?: boolean };
export function startDemoBackends(port: number) {
	if (g.__vidaDemoBackends) return;
	g.__vidaDemoBackends = true;
	createServer(handle)
		.on('error', (e) => console.error('[demo] no puedo abrir los servicios de ejemplo:', e.message))
		.listen(port, '127.0.0.1', () => console.log(`[demo] servicios de ejemplo en 127.0.0.1:${port}`));
}
