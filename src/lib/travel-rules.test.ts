// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { countryAt, fit, parseNewTrip, parsePath, project, stateOf, summarize, toTrip, upcoming, years, type Trip } from './travel-rules.ts';

const HOY = '2026-12-28';
const trip = (id: number, inicio: string | null, fin: string | null) => toTrip({ id, nombre: `V${id}`, inicio, fin, lugares: [] }, HOY)!;

test('el estado sale de las fechas', () => {
	assert.equal(stateOf('2026-08-20', '2026-08-30', HOY), 'hecho');
	assert.equal(stateOf('2026-12-23', '2026-12-28', HOY), 'en curso');
	assert.equal(stateOf('2026-12-28', null, HOY), 'en curso');
	assert.equal(stateOf('2027-03-01', '2027-03-04', HOY), 'planeado');
	assert.equal(stateOf(null, null, HOY), 'planeado');
});

test('lo que llega raro no rompe nada', () => {
	assert.equal(toTrip(null, HOY), null);
	assert.equal(toTrip({ nombre: 'sin id' }, HOY), null);
	const t = toTrip(
		{
			id: 1, nombre: ' ', inicio: '2026-05-10T00:00:00', fin: '2026-05-01', url: 'javascript:alert(1)',
			lugares: [null, { nombre: 'Nada', lat: 0, lng: 0 }, { nombre: 'Vacío', lat: null, lng: 3 }, { nombre: 'Fuera', lat: 95, lng: 3 }, { nombre: 'Lisboa', lat: '38.72', lng: '-9.14' }]
		},
		HOY
	)!;
	assert.equal(t.nombre, 'Viaje sin nombre');
	assert.deepEqual([t.inicio, t.fin], ['2026-05-10', '2026-05-10']);
	assert.equal(t.url, null);
	assert.deepEqual(t.lugares, [{ nombre: 'Lisboa', pais: null, lat: 38.72, lng: -9.14 }]);
});

test('un viaje nuevo: se limpia o dice qué falla', () => {
	assert.deepEqual(parseNewTrip({ nombre: ' Oporto ', ubicacion: '', inicio: '2027-05-01', fin: '' }), { nombre: 'Oporto', ubicacion: null, inicio: '2027-05-01', fin: '2027-05-01' });
	assert.throws(() => parseNewTrip({ nombre: ' ', inicio: '2027-05-01' }), /nombre/);
	assert.throws(() => parseNewTrip({ nombre: 'X' }), /fecha válida/);
	assert.throws(() => parseNewTrip({ nombre: 'X', inicio: '2027-02-30' }), /fecha válida/);
	assert.throws(() => parseNewTrip({ nombre: 'X', inicio: '2027-13-01' }), /fecha válida/);
	assert.throws(() => parseNewTrip({ nombre: 'X', inicio: '2027-05-02', fin: '2027-05-01' }), /antes de empezar/);
});

test('resumen del año: cuenta donde empieza y, en curso, hasta hoy', () => {
	const l: Trip[] = [
		trip(1, '2026-08-20', '2026-08-30'),
		trip(2, '2026-12-26', '2027-01-02'),
		trip(3, '2025-12-30', '2026-01-03'),
		trip(4, '2027-04-01', '2027-04-05'),
		trip(5, null, null)
	];
	assert.deepEqual(summarize(l, 2026, HOY), { viajes: 2, dias: 11 + 3, planeados: 0 });
	assert.deepEqual(summarize(l, null, HOY), { viajes: 3, dias: 11 + 3 + 5, planeados: 2 });
	assert.deepEqual(years(l, HOY), [2026, 2025]);
	assert.deepEqual(upcoming(l).map((t) => t.id), ['4', '5']);
});

test('encuadre: los puntos quedan dentro', () => {
	const p = [project(40.4, -3.7), project(10, -84)];
	const v = fit(p, 800, 400);
	for (const [x, y] of p) {
		assert.ok(Math.abs((x - v.x) * v.k) <= 400);
		assert.ok(Math.abs((y - v.y) * v.k) <= 200);
	}
	assert.ok(Number.isFinite(fit([p[0]], 800, 400).k));
});

test('el país de cada chincheta', () => {
	const map = (JSON.parse(readFileSync(new URL('./world-map.json', import.meta.url), 'utf8')) as [string, string][]).map(([id, d]) => ({ id, rings: parsePath(d) }));
	const at = (lat: number, lng: number) => countryAt(map, ...project(lat, lng));
	assert.equal(at(40.42, -3.7), '724'); // Madrid
	assert.equal(at(43.46, -3.8), '724'); // Santander, en la costa
	assert.equal(at(38.72, -9.14), '620'); // Lisboa
	assert.equal(at(9.39, -84.14), '188'); // Manuel Antonio
	assert.equal(at(-33.87, 151.21), '036'); // Sídney
	assert.equal(at(35, -40), null); // en medio del Atlántico
});
