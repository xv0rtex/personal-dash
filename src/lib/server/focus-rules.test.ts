// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canExtend, minutesDone, parseSubject, suggest, validLength } from './focus-rules.ts';

const T = 1_800_000_000_000;
const M = 60_000;
const r = { started_at: T, ends_at: T + 45 * M };

test('en qué: proyecto, hábito o lo que escribas', () => {
	assert.deepEqual(parseSubject('p:12'), { kind: 'p', id: 12 });
	assert.deepEqual(parseSubject('h:3'), { kind: 'h', id: 3 });
	assert.deepEqual(parseSubject('t:  Repasar   inglés '), { kind: 't', text: 'Repasar inglés' });
	for (const bad of ['', 'p:', 'p:0', 'p:x', 't:   ', 'x:1', null, 7]) assert.equal(parseSubject(bad), null);
});

test('cuánto: minutos enteros, de 5 a 180', () => {
	for (const ok of [5, 45, 180]) assert.ok(validLength(ok));
	for (const bad of [4, 181, 20.5, '45', NaN, null]) assert.ok(!validLength(bad));
});

test('al cortarlo cuentan los minutos completos; al llegar al final, los que eran', () => {
	assert.equal(minutesDone(r, T + 59_000), 0);
	assert.equal(minutesDone(r, T + 12 * M + 40_000), 12);
	assert.equal(minutesDone(r, T + 45 * M), 45);
	assert.equal(minutesDone(r, T + 300 * M), 45, 'aunque el servidor se entere tarde');
	assert.equal(minutesDone(r, T - M), 0, 'si el reloj retrocede');
});

test('se alarga hasta tres horas', () => {
	assert.ok(canExtend(r));
	assert.ok(canExtend({ started_at: T, ends_at: T + 170 * M }));
	assert.ok(!canExtend({ started_at: T, ends_at: T + 171 * M }));
});

test('propone lo de la última vez, el objetivo del hábito o 45', () => {
	assert.equal(suggest(null, null), 45);
	assert.equal(suggest(null, 20), 20);
	assert.equal(suggest(60, 20), 60);
	assert.equal(suggest(null, 5), 20);
	assert.equal(suggest(180, null), 90);
});
