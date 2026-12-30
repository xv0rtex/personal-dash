// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Tests de las cuentas de los hábitos: metas por semana, versión mínima, reparto de sesiones y openGym
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bestOf, daysLeft, earlySpan, MORNINGS, isDone, isFull, isWeekMilestone, parseGymEvent, pickSlots, starts, streakOf, tally, type Rule } from './habit-rules.ts';

const gym: Rule = { kind: 'bool', goal: null, min_goal: 10, days: '1111111', weekly: 3 };
const read: Rule = { kind: 'time', goal: 20, min_goal: 5, days: '1111111', weekly: null };
// 21 dic 2026 es lunes
const logs = (...d: string[]) => new Map(d.map((x) => [`2026-12-${x}`, 1]));
const W = { from: '08:00', to: '21:30', minutes: 60 };
const week = ['21', '22', '23', '24', '25', '26', '27'].map((d) => ({ date: `2026-12-${d}`, busy: [] }));

test('la versión mínima cuenta, pero no es el objetivo entero', () => {
	assert.deepEqual([4, 5, 20].map((v) => isDone(read, v)), [false, true, true]);
	assert.deepEqual([5, 20].map((v) => isFull(read, v)), [false, true]);
	assert.equal(isDone({ ...read, min_goal: null }, 19), false);
	assert.equal(isDone({ ...read, min_goal: 50 }, 20), true, 'un mínimo mayor que el objetivo no lo endurece');
	assert.equal(isDone(gym, 1), true);
	assert.equal(isDone(gym, undefined), false);
});

test('racha semanal: cuenta semanas, y un día suelto fallado no la rompe', () => {
	const l = logs('08', '10', '12', '14', '15', '20', '21');
	assert.equal(streakOf(gym, l, '2026-12-23'), 2, 'la semana en curso todavía no cuenta ni rompe');
	assert.equal(streakOf(gym, new Map([...l, ...logs('22', '23')]), '2026-12-23'), 3);
	assert.equal(streakOf(gym, logs('08', '10', '14', '15', '16'), '2026-12-23'), 1);
	assert.equal(bestOf(gym, logs('01', '02', '03', '08', '10', '12', '21'), '2026-12-23'), 2);
});

test('racha diaria: como siempre', () => {
	const l = new Map(['20', '21', '22'].map((d) => [`2026-12-${d}`, 6]));
	assert.equal(streakOf(read, l, '2026-12-23'), 3);
	assert.equal(streakOf({ ...read, days: '1111100' }, new Map([['2026-12-18', 20], ['2026-12-21', 20]]), '2026-12-22'), 2, 'el finde no tocaba');
});

test('hecho y previsto: a principio de semana no se da nada por perdido', () => {
	assert.deepEqual(tally(gym, logs(), '2026-12-21', 1), { done: 0, due: 0 });
	assert.deepEqual(tally(gym, logs('21'), '2026-12-26', 1), { done: 1, due: 1 });
	assert.deepEqual(tally(gym, logs('21'), '2026-12-27', 1), { done: 1, due: 2 });
	assert.deepEqual(tally(gym, logs('14', '15', '16', '17', '21'), '2026-12-23', 2), { done: 4, due: 4 }, 'pasarse de la meta no suma de más');
	assert.equal(daysLeft({ ...gym, days: '1111100' }, logs('23'), '2026-12-23').length, 2);
});

test('reparte las sesiones con un día de descanso y cuanto antes', () => {
	assert.deepEqual(pickSlots(week, W, 3).map((s) => s.date.slice(8)), ['21', '23', '25']);
	assert.deepEqual(pickSlots(week.slice(2), W, 2, ['2026-12-22']).map((s) => s.date.slice(8)), ['24', '26']);
	assert.deepEqual(pickSlots(week.slice(5), W, 3).map((s) => s.date.slice(8)), ['26', '27'], 'si no caben tres, las que quepan');
	assert.deepEqual(pickSlots([], W, 3), []);
});

test('horas: dentro del tramo, con margen con los eventos y sin repetir las descartadas', () => {
	const h = (n: number) => n * 60;
	const day = { date: '2026-12-21', busy: [{ start: h(9), end: h(18) }] };
	const w = { from: '17:00', to: '21:30', minutes: 60 };
	assert.deepEqual(starts(day, w, new Set())[0], { date: '2026-12-21', start: '18:15', end: '19:15' });
	assert.equal(starts(day, w, new Set(['2026-12-21 18:15']))[0].start, '19:15');
	assert.equal(starts({ ...day, from: h(20) + 5 }, w, new Set())[0].start, '20:15');
	assert.deepEqual(starts({ date: '2026-12-21', busy: [{ start: h(16), end: h(21) }] }, w, new Set()), []);
});

test('openGym: distingue un entreno terminado de lo demás', () => {
	const workout = { id: 'w_1', name: 'Push', date: '2026-12-21', durationMin: 61 };
	assert.deepEqual(parseGymEvent({ version: 1, id: 'evt_1', type: 'workout.finished', data: { workout } }), { type: 'workout.finished', test: false, date: '2026-12-21', minutes: 61, what: null });
	assert.equal(parseGymEvent({ version: 1, id: 'evt_2', type: 'workout.finished', test: true, data: {} })?.test, true);
	assert.equal(parseGymEvent({ version: 1, id: 'evt_3', type: 'weighin.logged', data: { weighin: { weight: 80 } } })?.date, null);
	assert.equal(parseGymEvent({ value: 30 }), null);
	assert.equal(parseGymEvent(null), null);
});

test('día opcional: suma si vas, pero solo se propone si no caben los otros', () => {
	const r: Rule = { ...gym, days: '1010102' };
	assert.deepEqual(daysLeft(r, logs('21'), '2026-12-25'), ['2026-12-25', '2026-12-27']);
	assert.deepEqual(tally(r, logs('21', '23', '25', '27'), '2026-12-27', 1), { done: 3, due: 3 });
	const days = [week[0], week[2], week[4], { ...week[6], tier: 1 }];
	assert.deepEqual(pickSlots(days, W, 3).map((s) => s.date.slice(8)), ['21', '23', '25']);
	assert.deepEqual(pickSlots([{ ...week[0], tier: 2 }, { ...week[6], tier: 1 }], W, 1).map((s) => s.date.slice(8)), ['27'], 'antes un día opcional que juntar dos deportes');
	const full = { ...week[2], busy: [{ start: 0, end: 1440 }] };
	assert.deepEqual(pickSlots([week[0], full, week[4], { ...week[6], tier: 1 }], W, 3).map((s) => s.date.slice(8)), ['21', '25', '27']);
});

test('antes de trabajar: hacia atrás desde la hora de entrada de cada día, y si no, al plan B', () => {
	const w = { from: '18:00', to: '21:30', minutes: 40 };
	const M = { ...MORNINGS, work: ['08:30', '', '09:30', '', '10:00', '', ''] };
	const day = (i: number, extra = {}) => ({ ...week[i], early: earlySpan(M, i), ...extra });
	const first = (d: Parameters<typeof starts>[0], avoid = new Set<string>()) => starts(d, w, avoid)[0]?.start;
	assert.deepEqual([0, 2, 4].map((i) => first(day(i))), ['07:15', '08:15', '08:45']);
	assert.equal(first(day(0), new Set(['2026-12-21 07:15'])), '18:00', 'otras horas');
	assert.equal(first(day(0, { from: 9 * 60 })), '18:00', 'la mañana ya ha pasado');
	assert.equal(first(day(2, { busy: [{ start: 8 * 60, end: 9 * 60 }] })), '07:05', 'algo a las 8: antes de eso');
	assert.equal(earlySpan(M, 1), undefined);
	assert.deepEqual(earlySpan(M, 1, 8 * 60 + 10), { start: 360, end: 455 }, 'si sales de casa, manda la salida');
	assert.equal(earlySpan(M, 1, 14 * 60), undefined, 'una salida por la tarde no cuenta');
	assert.equal(first({ ...week[6], opens: 600 }), '10:00');
});

test('una semana en pausa ni suma ni rompe la racha', () => {
	const r: Rule = { kind: 'bool', goal: null, min_goal: null, days: '0101010', weekly: 1 };
	const logs = new Map([['2027-06-01', 1], ['2027-06-15', 1]]);
	assert.equal(streakOf(r, logs, '2027-06-16'), 1);
	const paused = { ...r, skip: (m: string) => m === '2027-06-07' };
	assert.equal(streakOf(paused, logs, '2027-06-16'), 2);
	assert.equal(bestOf(paused, logs, '2027-06-16'), 2);
	assert.deepEqual(tally(paused, logs, '2027-06-16', 3), { done: 2, due: 2 });
});

test('una sesión puede durar distinto según el día', () => {
	const w = { from: '10:00', to: '14:00', minutes: 40 };
	const days = [{ date: '2027-06-08', busy: [] }, { date: '2027-06-12', busy: [], minutes: 95 }];
	assert.deepEqual(pickSlots(days, w, 2).map((s) => `${s.start}-${s.end}`), ['10:00-10:40', '10:00-11:35']);
});

test('openGym: distingue la fuerza del cardio', () => {
	const what = (...sets: object[]) => parseGymEvent({ type: 'workout.finished', data: { workout: { exercises: [{ sets }] } } })?.what;
	assert.equal(what({ minutes: 30, speedKmh: 9 }), 'cardio');
	assert.equal(what({ minutes: 5 }, { weight: 60, reps: 8 }), 'strength');
	assert.equal(what({ seconds: 60 }), 'strength');
	assert.equal(what(), null);
});

test('semanas que se celebran', () => {
	assert.deepEqual([1, 2, 3, 4, 52, 53, 78].map(isWeekMilestone), [false, true, false, true, true, false, true]);
});
