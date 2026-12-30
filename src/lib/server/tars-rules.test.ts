// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Tests de la iniciativa de TARS: qué tema gana, cuándo se calla y qué huecos ve
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bar, freeGaps, hourWeight, isMilestone, kindWeight, mayAct, patternDue, rank, type Past } from './tars-rules.ts';

const NOW = 1_800_000_000_000;
const H = 3_600_000;
const D = 24 * H;
const p = (answer: string, days: number, kind = 'proyecto', key = 'x'): Past => ({ kind, key, answer, at: NOW - days * D });

test('hacerle caso sube el peso; ignorarlo lo baja', () => {
	assert.equal(kindWeight('proyecto', [], NOW), 1);
	assert.ok(kindWeight('proyecto', [p('voy', 3), p('reserva', 5)], NOW) > 1);
	assert.ok(kindWeight('proyecto', [p('', 3), p('no', 5)], NOW) < 1);
	assert.equal(kindWeight('proyecto', [p('', 0.1)], NOW), 1, 'recién mandado: todavía puede contestar');
	assert.equal(kindWeight('proyecto', [p('', 3, 'racha')], NOW), 1, 'cada tipo va por su cuenta');
	assert.ok(kindWeight('proyecto', Array.from({ length: 28 }, (_, i) => p('voy', i + 1)), NOW) <= 1.3);
});

test('cuatro seguidos sin éxito: descansa una semana y luego vuelve', () => {
	const four = [p('', 1), p('no', 3), p('', 5), p('deja', 7)];
	assert.equal(kindWeight('proyecto', four, NOW), 0);
	assert.ok(kindWeight('proyecto', four, NOW + 7 * D) >= 0.4);
	assert.ok(kindWeight('proyecto', [p('voy', 1), ...four], NOW) > 0);
});

test('no repite tema en dos días, respeta lo silenciado y el mínimo', () => {
	const c = (key: string, score: number) => ({ kind: 'proyecto' as const, key, score });
	const all = [c('a', 60), c('b', 80), c('c', 90), c('d', 20)];
	assert.deepEqual(rank(all, [p('voy', 1, 'racha', 'c')], new Set(['b']), 45, NOW).map((x) => x.key), ['a']);
	assert.deepEqual(rank(all, [], new Set(), 45, NOW).map((x) => x.key), ['c', 'b', 'a']);
	assert.deepEqual(rank([], [], new Set(), 45, NOW), []);
});

test('huecos libres con eventos solapados, pegados y fuera del tramo', () => {
	const h = (n: number) => n * 60;
	assert.deepEqual(freeGaps([], h(17), h(22), 45), [{ start: h(17), end: h(22) }]);
	assert.deepEqual(freeGaps([{ start: h(18), end: h(20) }, { start: h(19), end: h(19.5) }], h(17), h(22), 45), [
		{ start: h(17), end: h(18) },
		{ start: h(20), end: h(22) }
	]);
	assert.deepEqual(freeGaps([{ start: h(9), end: h(17.5) }, { start: h(18), end: h(23) }], h(17), h(22), 45), []);
	assert.deepEqual(freeGaps([{ start: h(22.5), end: h(23) }], h(21), h(22), 45), [{ start: h(21), end: h(22) }]);
});

test('rachas que se celebran', () => {
	assert.deepEqual([6, 7, 14, 15, 100, 120, 150, 365].map(isMilestone), [false, true, true, false, true, false, true, true]);
});

test('el momento lo elige él: ni en un evento, ni pegado a otra, y por la mañana solo lo importante', () => {
	const b = (min: number, o: object = {}) => bar({ min, busy: [], sent: 0, sinceLast: 9999, level: 'normal', ...o });
	const h = (n: number) => n * 60;
	assert.ok(b(h(11)) > b(h(14)) && b(h(14)) > b(h(18)));
	assert.equal(b(h(18)), 45);
	assert.equal(b(h(9)), Infinity);
	assert.equal(b(h(21.5)), Infinity);
	assert.equal(b(h(18), { busy: [{ start: h(17), end: h(19) }] }), Infinity);
	assert.equal(b(h(16), { busy: [{ start: h(16.25), end: h(17) }] }), Infinity);
	assert.equal(b(h(18), { sinceLast: 60 }), Infinity);
	assert.equal(b(h(18), { sent: 2 }), Infinity);
	assert.equal(b(h(18), { sent: 1 }), 53);
	assert.equal(b(h(18), { level: 'off' }), Infinity);
});

test('aprende a qué hora le haces caso', () => {
	const hourOf = (at: number) => (at % D) / H;
	const at = (days: number, hour: number) => Math.floor(NOW / D) * D - days * D + hour * H;
	const log = [1, 2, 3, 4, 5].flatMap((d) => [{ kind: 'proyecto', key: 'x', answer: '', at: at(d, 11) }, { kind: 'proyecto', key: 'x', answer: 'voy', at: at(d, 18) }]);
	assert.ok(hourWeight(log, 11, hourOf, NOW) < 1);
	assert.ok(hourWeight(log, 18, hourOf, NOW) > 1);
	assert.equal(hourWeight(log.slice(0, 4), 11, hourOf, NOW), 1, 'con pocos datos, nada');
});

test('lo que hace por su cuenta: dos al día, y si se lo deshaces, para', () => {
	const today = (at: number) => NOW - at < 12 * H;
	const a = (answer: string, days: number) => p(answer, days, 'acto');
	assert.equal(mayAct([], today, NOW), true);
	assert.equal(mayAct([a('', 0.1), a('', 0.2)], today, NOW), false);
	assert.equal(mayAct([a('deshecho', 1), a('deshecho', 3)], today, NOW), false);
	assert.equal(mayAct([a('deshecho', 8), a('deshecho', 9)], today, NOW), true);
	assert.equal(mayAct([a('voy', 1), a('deshecho', 3)], today, NOW), true);
});

test('un patrón, una vez al mes, y no dos seguidos', () => {
	const x = [p('', 5, 'patron', 'patron:a')];
	assert.equal(patternDue('patron:a', x, NOW), false);
	assert.equal(patternDue('patron:b', x, NOW), true);
	assert.equal(patternDue('patron:b', [p('', 1, 'patron', 'patron:a')], NOW), false);
});
