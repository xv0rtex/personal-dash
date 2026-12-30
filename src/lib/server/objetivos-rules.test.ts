// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import test from 'node:test';
import assert from 'node:assert/strict';
import { addMonths, bar, busyOf, leftToday, lookBack, monthMarks, movieSlot, parseDiary, weekLevel, windowOf, weekRow } from './objetivos-rules.ts';
import { mondayOf } from './habit-rules.ts';
import { addDays } from '../time.ts';

const daily = { kind: 'time' as const, goal: 20, min_goal: null, days: '1111111', weekly: null };
const gym = { kind: 'bool' as const, goal: null, min_goal: null, days: '1111111', weekly: 3 };
const logs = (monday: string, days: number[], v = 1) => new Map(days.map((d) => [addDays(monday, d), v]));

test('se ven nueve meses atrás y tres adelante, sin huecos', () => {
	const m = windowOf('2026-12-28');
	assert.equal(m[0], '2026-03-23');
	assert.equal(m.at(-1), '2027-03-22');
	assert.ok(m.every((d, i) => !i || d === addDays(m[i - 1], 7)));
	// Siempre está la semana de hoy, y casi un año entero
	for (const d of ['2027-01-01', '2027-05-31', '2028-02-29', '2027-08-31']) {
		const w = windowOf(d);
		assert.ok(w.includes(mondayOf(d)));
		assert.ok(w.length >= 52 && w.length <= 54);
		const marks = monthMarks(w);
		assert.ok(marks.every((x, i) => !i || x.week - marks[i - 1].week >= 3));
	}
	// Cualquier día del año: semanas distintas y sitio para cada etiqueta (el 29 de diciembre salía abril dos veces)
	for (let d = '2026-12-01', i = 0; i < 800; i++, d = addDays(d, 1)) {
		const w = windowOf(d);
		const at = monthMarks(w).map((x) => x.week);
		assert.equal(new Set(at).size, at.length, d);
		assert.ok(at.length >= 11 && w.length - at.at(-1)! >= 3, d);
	}
	assert.equal(addMonths('2027-03-31', -1), '2027-02-28');
	assert.equal(addMonths('2027-01-15', -1), '2026-12-15');
});

test('una semana diaria perdona un fallo y la semanal pide su meta', () => {
	const mon = '2027-01-04';
	assert.equal(weekLevel(daily, logs(mon, [0, 1, 2, 3, 4, 5], 20), mon, '2027-02-01'), 3);
	assert.equal(weekLevel(daily, logs(mon, [0, 1, 2, 3, 4], 20), mon, '2027-02-01'), 2);
	assert.equal(weekLevel(daily, logs(mon, [0], 20), mon, '2027-02-01'), 1);
	assert.equal(weekLevel(daily, new Map(), mon, '2027-02-01'), 0);
	assert.equal(weekLevel({ ...daily, days: '1111000' }, logs(mon, [0, 1, 2], 20), mon, '2027-02-01'), 2);
	assert.equal(weekLevel(gym, logs(mon, [0, 2, 4]), mon, '2027-02-01'), 3);
	assert.equal(weekLevel(gym, logs(mon, [0]), mon, '2027-02-01'), 1);
	// A mitad de semana, lo que aún no ha llegado no resta
	assert.equal(weekLevel(daily, logs(mon, [0, 1], 20), mon, '2027-01-05'), 2);
});

test('la cuenta va sobre lo pasado, y la semana de ahora solo si ya está', () => {
	const m = windowOf('2027-10-01');
	const l = new Map([...logs(m[0], [0, 2, 4]), ...logs(m[1], [0]), ...logs(m[2], [0])]);
	const row = weekRow(gym, l, m, addDays(m[2], 1), '2026-01-01');
	assert.deepEqual([row.done, row.of], [1, 2]);
	assert.equal(row.cells[2].now, true);
	assert.equal(row.cells[3].level, 'future');
	const later = weekRow({ ...gym, skip: (x: string) => x === m[1] }, l, m, addDays(m[2], 1), m[1]);
	assert.equal(later.cells[0].level, 'before');
	assert.equal(later.cells[1].level, 'rest');
	assert.deepEqual([later.done, later.of], [0, 0]);
});

test('barras: lo hecho, lo calculado y lo previsto', () => {
	assert.deepEqual(bar(daily, 'd', 10, false, false), { date: 'd', kind: 'part', height: 50 });
	assert.equal(bar(daily, 'd', 25, false, false).kind, 'full');
	assert.equal(bar(daily, 'd', 25, true, false).kind, 'est');
	assert.equal(bar(gym, 'd', undefined, false, true).kind, 'plan');
	assert.equal(bar(gym, 'd', undefined, false, false).kind, 'rest');
});

test('lo que queda hoy, en una frase', () => {
	const read = { name: 'Lectura', kind: 'time' as const, goal: 20, unit: null, today: 12 };
	const steps = { name: 'Pasos', kind: 'count' as const, goal: 8000, unit: 'pasos', today: 5240 };
	const stretch = { name: 'Estirar', kind: 'bool' as const, goal: null, unit: null, today: null };
	const sleep = { name: 'Sueño', kind: 'time' as const, goal: 420, unit: null, today: 300 };
	assert.equal(leftToday([read, steps, stretch], 5), 'Te queda: 8 min de lectura, 2.760 pasos y estirar.');
	assert.equal(leftToday([{ ...read, name: 'Leer', kind: 'count', unit: 'min' }], 5), 'Te queda: leer 8 min.');
	assert.equal(leftToday([sleep], 5), 'Lo demás de hoy, hecho.');
	assert.equal(leftToday([], 5), 'Hoy, todo hecho.');
	assert.equal(leftToday([], 0), 'Hoy no toca nada: descansa.');
});

test('la peli cabe después de lo que tengas, y no de madrugada', () => {
	assert.deepEqual(movieSlot(124, [], 18 * 60), { start: '20:30', end: '22:34' });
	assert.deepEqual(movieSlot(124, [busyOf('20:00', '21:15')], 18 * 60), { start: '21:30', end: '23:34' });
	assert.deepEqual(movieSlot(120, [], 21 * 60 + 40), { start: '22:00', end: '00:00' });
	assert.equal(movieSlot(180, [], 22 * 60), null);
	assert.equal(movieSlot(90, [busyOf('19:00', '01:00', true)], 18 * 60), null);
});

test('diario: frase y nota, las dos opcionales', () => {
	assert.deepEqual(parseDiary({ text: ' hola \r\n' }), { text: 'hola', score: null });
	assert.deepEqual(parseDiary({ score: 0 }), { text: '', score: 0 });
	assert.throws(() => parseDiary({ score: 11 }));
	assert.throws(() => parseDiary({ score: 7.5 }));
	assert.throws(() => parseDiary({ score: '7' }));
	assert.throws(() => parseDiary({ text: 'a'.repeat(20_001) }));
});

test('echar la vista atrás: el año pasado o, si no, el mes', () => {
	assert.deepEqual(lookBack('2027-03-31', (d) => d === '2027-02-28'), { date: '2027-02-28', label: 'month' });
	assert.deepEqual(lookBack('2028-03-16', () => true), { date: '2027-03-16', label: 'year' });
	assert.deepEqual(lookBack('2027-01-05', (d) => d === '2026-12-05'), { date: '2026-12-05', label: 'month' });
	assert.equal(lookBack('2027-01-05', () => false), null);
});
