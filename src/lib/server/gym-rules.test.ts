// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groupOf, guessGroup, isLegDay, legsBeforeLong, oneRep, parseWeek, routinesFor, sameRoutine, statsOf, toEvents, toRuns, toWeek, volumeOf, weekDiff, type Done, type RoutineDay } from './gym-rules.ts';
import { parseWorkout } from './training-rules.ts';

const plan = ['Sesión C · Pierna', '', 'Sesión A · Empuje', '', 'Sesión B · Tirón', '', 'Sesión D · Movilidad'];
const day = (gym: RoutineDay['gym'], ...did: string[]): RoutineDay => ({ gym, did });

test('reconoce la misma rutina aunque se escriba distinto', () => {
	assert.ok(sameRoutine('Sesión C · Pierna', 'sesion c - pierna'));
	assert.ok(!sameRoutine('Sesión C · Pierna', 'Sesión A · Pecho'));
	assert.ok(sameRoutine('Pierna y glúteo', 'PIERNA'));
	assert.ok(!sameRoutine('', 'Pierna'));
	assert.ok(isLegDay('Sesión C · Pierna') && !isLegDay('Sesión D · Movilidad'));
});

test('cada día lleva su rutina', () => {
	assert.deepEqual(routinesFor(plan, [day('due'), day(null), day('due'), day(null), day('due'), day(null), day('optional')]), [plan[0], null, plan[2], null, plan[4], null, plan[6]]);
});

test('si haces otra o la sesión cambia de día, queda la que falta', () => {
	// La de pierna, el martes y sin planificar; el resto sigue igual
	assert.deepEqual(routinesFor(plan, [day('missed'), day('done', 'Sesión C'), day('due'), day(null), day('due'), day(null), day(null)]), [plan[0], 'Sesión C', plan[2], null, plan[4], null, null]);
	// Pierna sin hacer y movida al jueves
	assert.deepEqual(routinesFor(plan, [day('missed'), day(null), day('done', plan[2]), day('due'), day('due'), day(null), day(null)]).slice(3, 5), [plan[0], plan[4]]);
	// El martes ya hizo la del miércoles: el miércoles le queda pierna
	assert.equal(routinesFor(plan, [day('missed'), day('done', 'Sesión A'), day('due'), day(null), day('due'), day(null), day(null)])[2], plan[0]);
	// Marcado a mano, sin detalle: se da por hecha la suya
	assert.equal(routinesFor(plan, [day('done'), day('due'), day(null), day(null), day(null), day(null), day(null)])[1], plan[2]);
});

test('avisa de pierna la víspera de la larga', () => {
	const pending = Array(7).fill(true);
	const long = [false, false, false, false, false, true, false];
	assert.equal(legsBeforeLong([null, null, null, null, plan[0], null, null], pending, long), 4);
	assert.equal(legsBeforeLong([plan[0], null, null, null, plan[4], null, null], pending, long), -1);
	assert.equal(legsBeforeLong([null, null, null, null, plan[0], null, null], Array(7).fill(false), long), -1);
});

test('el reparto se guarda limpio', () => {
	assert.deepEqual(parseWeek(['  a  b ', 1, '', '', '', '', 'x']), ['a b', '', '', '', '', '', 'x']);
	assert.equal(parseWeek(['a']), null);
});

test('agrupa por músculo', () => {
	assert.equal(groupOf('upper arms', 'triceps'), 'Tríceps');
	assert.equal(groupOf('chest', 'pectorals'), 'Pecho');
	assert.equal(groupOf('full body', 'quads'), 'Pierna');
	assert.equal(groupOf('cardio', undefined), null);
	const names: [string, string][] = [['press de banca con barra', 'Pecho'], ['barbell bench press', 'Pecho'], ['Remo con barra', 'Espalda'], ['Curl de bíceps', 'Bíceps'], ['curl femoral tumbado', 'Pierna'], ['Peso muerto rumano', 'Pierna'], ['Plancha', 'Core'], ['elevación de piernas colgado', 'Core'], ['elevaciones laterales', 'Hombro'], ['dumbbell triceps extension', 'Tríceps'], ['Dominadas', 'Espalda'], ['algo raro', 'Otros']];
	for (const [n, g] of names) assert.equal(guessGroup(n), g, n);
});

const done = (date: string, weight: number, over: Partial<Done> = {}): Done => ({
	id: date, date, name: 'x', minutes: 40, unit: 'kg', records: [],
	exercises: [{ id: 'press', name: 'Press', group: 'Pecho', sets: [{ weight, reps: 8 }, { weight, reps: 8 }] }, { id: 'bici', name: 'Bici', group: null, sets: [{ minutes: 10 }] }],
	...over
});

test('estadísticas: semanas, comparación, músculos y progreso', () => {
	const list = [done('2026-11-02', 50), done('2026-11-25', 55), done('2026-12-07', 60), done('2026-12-28', 65)];
	const s = statsOf(list, '2026-12-29');
	assert.equal(s.weeks.length, 12);
	assert.equal(s.weeks.at(-1)!.monday, '2026-12-28');
	assert.deepEqual(s.weeks.at(-1), { monday: '2026-12-28', workouts: 1, sets: 2, kg: 1040, minutes: 40 });
	assert.deepEqual(s.recent, { workouts: 2, sets: 4, kg: 2000, minutes: 80 });
	assert.equal(s.before!.workouts, 1);
	assert.equal(s.muscles.find((m) => m.group === 'Pecho')!.sets, 4);
	assert.equal(s.progress.length, 1);
	assert.equal(s.progress[0].kind, 'rm');
	assert.equal(s.progress[0].change, 19);
	assert.equal(statsOf(list.slice(2), '2026-12-29').before, null);
	assert.deepEqual(statsOf([], '2026-12-29').recent, { workouts: 0, sets: 0, kg: 0, minutes: 0 });
	assert.equal(Math.round(oneRep({ weight: 60, reps: 8 })!), 76);
	assert.equal(oneRep({ weight: 60, reps: 20 }), null);
	assert.equal(volumeOf(done('2026-01-01', 0, { unit: 'lb', exercises: [{ id: 'a', name: 'a', group: 'Pecho', sets: [{ weight: 100, reps: 10 }] }] })) | 0, 453);
});

const state = {
	unit: 'kg',
	customEx: [{ id: 'c1', name: 'Mi curl' }],
	routines: [{ id: 'a', name: 'Sesión A Pecho' }, { id: 'b', name: 'Sesión C Pierna' }],
	week: { '0': [], '1': ['a'], '3': 'b' },
	workouts: [
		{ id: 'w1', d: '2026-12-29', name: 'Sesión C', start: 1000, end: 1000 + 45 * 60_000, prs: ['0043'], entries: [{ id: '0043', sets: [{ w: 40, r: 5, phase: 'warmup', done: true }, { w: 80, r: 5, done: true }, { w: 80, r: 5, done: false }] }, { id: 'c1', sets: [{ sides: { L: { w: 10, r: 12, done: true }, R: { w: 12, r: 10, done: true } } }] }] },
		{ id: 'w2', d: 'mal', entries: [] }
	],
	activities: { r1: { d: '2026-12-26', sport: 'run', min: 24, km: 2.5, src: 'ah' }, r2: { _ts: 1 }, r3: { d: '2026-12-26', sport: 'ride', min: 60 } }
};

test('lee lo que guarda openGym como si lo mandara su aviso', () => {
	const [e, ...rest] = toEvents(state, (id) => (id === '0043' ? 'sentadilla con barra' : undefined));
	assert.equal(rest.length, 0);
	assert.deepEqual(parseWorkout(e.event), {
		id: 'w1', date: '2026-12-29', name: 'Sesión C', minutes: 45, unit: 'kg', records: ['0043'],
		exercises: [{ id: '0043', name: 'sentadilla con barra', sets: [{ weight: 80, reps: 5 }] }, { id: 'c1', name: 'Mi curl', sets: [{ weight: 12, reps: 10, total: 240 }] }]
	});
	assert.deepEqual(toRuns(state), [{ id: 'r1', date: '2026-12-26', km: 2.5, minutes: 24 }]);
	assert.deepEqual(toEvents(null, () => undefined), []);
	assert.deepEqual(toRuns('x'), []);
});

test('compara el plan semanal de openGym con el tuyo', () => {
	const w = toWeek(state)!;
	assert.deepEqual(w.week, ['Sesión A Pecho', '', 'Sesión C Pierna', '', '', '', '']);
	const diff = weekDiff(plan, w.week);
	assert.deepEqual(diff.map((d) => d.day), [0, 2, 4, 6]);
	assert.deepEqual(weekDiff(plan, plan), []);
	assert.equal(toWeek({}), null);
});
