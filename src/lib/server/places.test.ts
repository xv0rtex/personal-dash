// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Tests del sitio del tiempo: qué nombre sale según dónde estés y cuánto dura
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { placeAt, placeNamed, stillThere } from './places.ts';

const home = { name: 'Mi casa', lat: 40.3049, lon: -3.7311 };
const mine = [home, { name: 'Oficina', lat: 40.45, lon: -3.6 }];
const at = (lat: number, lon: number) => placeAt({ lat, lon }, mine).name;

test('cada sitio tuyo sale con su nombre', () => {
	assert.equal(at(40.308, -3.736), 'Mi casa');
	assert.equal(at(40.32, -3.752), 'Mi casa', 'cerca de casa es casa, aunque Leganés quede más a mano');
	assert.equal(at(40.453, -3.603), 'Oficina');
	assert.equal(at(40.031, -3.6), 'Aranjuez');
	assert.equal(at(43.46, -3.82), 'Santander');
});

test('lejos de todo, la zona va redondeada y no la posición exacta', () => {
	const p = placeAt({ lat: 43.1234, lon: -3.8567 }, mine);
	assert.match(p.name, /^Cerca de /);
	assert.deepEqual([p.lat, p.lon], [43.1, -3.9]);
	assert.equal(at(48.8566, 2.3522), 'Tu ubicación');
});

test('sin sitios configurados también funciona', () => assert.equal(placeAt(home, []).name, 'Getafe'));

test('se busca por nombre sin tildes ni mayúsculas', () => {
	assert.equal(placeNamed('leganes', mine)?.name, 'Leganés');
	assert.equal(placeNamed('Santander', mine)?.name, 'Santander');
	assert.equal(placeNamed('Atlantis', mine), null);
	assert.equal(placeNamed('  ', mine), null);
});

test('la última ubicación caduca antes cerca de casa que de viaje', () => {
	const h = 3_600_000;
	const work = { ...mine[1], at: 0 };
	const trip = { name: 'Santander', lat: 43.462, lon: -3.81, at: 0 };
	assert.equal(stillThere(work, home, 2 * h), true);
	assert.equal(stillThere(work, home, 4 * h), false);
	assert.equal(stillThere(trip, home, 40 * h), true);
	assert.equal(stillThere(trip, home, 49 * h), false);
});
