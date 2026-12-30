// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clashes, cleanItems, freeText, isThere, type Busy } from './week-rules.ts';

const now = { date: '2026-12-28', minute: 20 * 60 };
const gym = { title: 'Gym', date: '2026-12-30', start: '07:45', end: '08:25' };

test('limpia lo que llega y acepta horas de una cifra', () => {
	assert.deepEqual(cleanItems([{ ...gym, start: '7:45', end: '8:25', habit_id: 3, notes: ' piernas ' }], now), [{ ...gym, habit_id: 3, notes: 'piernas' }]);
	assert.deepEqual(cleanItems([{ ...gym, habit_id: 'x' }], now), [gym]);
});

test('no deja guardar lo pasado, lo lejano ni lo que está mal', () => {
	const bad = (o: object, re: RegExp) => assert.throws(() => cleanItems([{ ...gym, ...o }], now), re);
	bad({ date: '2026-12-27' }, /ya ha pasado/);
	bad({ date: '2026-12-28', start: '19:00', end: '20:30' }, /ya ha pasado/);
	bad({ date: '2027-02-01' }, /próximos/);
	bad({ date: '2026-12-32' }, /AAAA-MM-DD/);
	bad({ date: '2027-02-30' }, /AAAA-MM-DD/);
	bad({ end: '07:00' }, /después de empezar/);
	bad({ end: undefined }, /HH:MM/);
	bad({ title: ' ' }, /título/);
	assert.throws(() => cleanItems([], now), /vacío/);
	assert.throws(() => cleanItems(Array(15).fill(gym), now), /demasiadas/);
});

test('ve lo que se pisa con el calendario y dentro del mismo plan', () => {
	const busy: Busy[] = [{ start: 8 * 60, end: 9 * 60, title: 'Dentista' }];
	assert.match(clashes([gym], () => busy)[0], /Dentista/);
	assert.equal(clashes([gym], () => [{ start: 505, end: 600, title: 'Justo después' }]).length, 0);
	assert.match(clashes([gym, { ...gym, title: 'Correr' }], () => [])[0], /Correr.*Gym/);
	assert.equal(clashes([gym, { ...gym, date: '2026-12-31' }], () => []).length, 0);
});

test('reconoce lo que ya estaba guardado', () => {
	assert.ok(isThere(gym, [{ start: 465, end: 505, title: 'gym' }]));
	assert.ok(!isThere(gym, [{ start: 480, end: 520, title: 'Gym' }]));
});

test('cuenta los ratos libres de una hora o más', () => {
	assert.equal(freeText([{ start: 600, end: 660 }, { start: 690, end: 800 }]), '08:00–10:00, 13:20–22:00');
	assert.equal(freeText([{ start: 0, end: 1440 }]), 'nada');
	assert.equal(freeText([], 21 * 60 + 30), 'nada');
});
