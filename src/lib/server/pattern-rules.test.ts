// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { change, findPatterns, links, opensChange, weekdaySlump, zScore, type Day, type Series } from './pattern-rules.ts';

const TODAY = '2026-12-29'; // martes
const date = (ago: number) => new Date(Date.parse(`${TODAY}T12:00:00Z`) - ago * 86_400_000).toISOString().slice(0, 10);
const days = (n: number, done: (date: string, ago: number) => boolean): Day[] => Array.from({ length: n }, (_, i) => n - i).map((ago) => ({ date: date(ago), done: done(date(ago), ago) }));
const s = (d: Day[], weekly = false): Series => ({ id: 1, name: 'Lectura', weekly, days: d });
const friday = (d: string) => new Date(`${d}T12:00:00Z`).getUTCDay() === 5;

test('el día que se te cae, y ninguno si va parejo', () => {
	const p = weekdaySlump(s(days(70, (d, i) => !friday(d) && i % 6 !== 0)));
	assert.match(p!.title, /los viernes/);
	assert.match(p!.facts, /0 de 10/);
	assert.equal(weekdaySlump(s(days(70, (_, i) => i % 3 !== 0))), null);
	assert.equal(weekdaySlump(s(days(20, (d) => !friday(d)))), null, 'con tres viernes no se sabe');
	assert.equal(weekdaySlump(s(days(70, (d) => !friday(d)), true)), null, 'meta semanal: no toca un día fijo');
});

test('vas a menos o a más', () => {
	assert.equal(change(s(days(56, (_, i) => (i > 14 ? i % 5 !== 0 : i % 4 === 0))), TODAY)?.good, false);
	assert.equal(change(s(days(56, (_, i) => (i > 14 ? i % 4 === 0 : i % 7 !== 0))), TODAY)?.good, true);
	assert.equal(change(s(days(56, (_, i) => i % 2 === 0)), TODAY), null);
	assert.equal(change(s(days(15, () => false)), TODAY), null, 'sin historia no hay con qué comparar');
});

test('qué va con qué: solo si es claro, y nunca consigo mismo', () => {
	const short = new Map(days(60, (_, i) => i % 3 === 0).map((d) => [d.date, d.done]));
	const f = { key: 'sueno', yes: 'cuando duerme menos de 6 h 30', no: 'cuando duerme más', days: short };
	const p = links([s(days(60, (d, i) => (short.get(d) ? i % 9 === 0 : i % 5 !== 0)))], [f]);
	assert.equal(p.length, 1);
	assert.match(p[0].facts, /no está claro que lo uno cause/);
	assert.equal(links([s(days(60, (_, i) => i % 2 === 0))], [f]).length, 0);
	assert.equal(links([s(days(60, (d) => !short.get(d)))], [{ ...f, skip: 1 }]).length, 0);
});

test('por casualidad salen pocos: hábitos al azar', () => {
	let seed = 7;
	const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
	let found = 0;
	for (let i = 0; i < 200; i++) found += findPatterns([s(days(84, () => rnd() < 0.65))], [{ key: 'x', yes: 'a', no: 'b', days: new Map(days(84, () => rnd() < 0.4).map((d) => [d.date, d.done])) }], TODAY).length;
	assert.ok(found <= 10, `${found} de 200`);
});

test('aperturas de una app', () => {
	assert.match(opensChange('instagram', 'Instagram', 14, 8)!.title, /cada vez más/);
	assert.equal(opensChange('instagram', 'Instagram', 8, 15)!.good, true);
	assert.equal(opensChange('instagram', 'Instagram', 9, 8), null);
	assert.equal(opensChange('instagram', 'Instagram', 3, 1), null);
	assert.equal(opensChange('instagram', 'Instagram', 9, null), null);
	assert.equal(zScore({ n: 0, k: 0 }, { n: 5, k: 1 }), 0);
});
