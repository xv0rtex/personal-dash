// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addDays, daysBetween } from '../time.ts';
import { adviceFor, buildPlan, mergeRun, paceOf, parseGymRun, place, repeatWeek, replan, resume, sessionDates, sessionTitle, totalMinutes, UNITS, unitOf, weeksNeeded, weeksShort, type Placed, type RunConfig } from './run-rules.ts';

const cfg = (o: Partial<RunConfig> = {}): RunConfig => ({ start: '2027-01-04', level: 'cero', days: [1, 3, 5], long: 5, race: null, raceName: '', ...o });
const run = (o: Partial<Placed>): Placed => ({ date: '2027-01-05', km: null, minutes: null, feel: null, monday: '', slot: null, ...o });

test('la tirada larga nunca sube más de un 10 % sobre la más larga de los 30 días anteriores', () => {
	for (const race of [null, '2027-10-24', '2027-12-19']) {
		const longs = buildPlan(cfg({ race })).map((w) => unitOf(w)).filter((u) => !u.id.startsWith('c'));
		for (let i = 1; i < longs.length - 1; i++) {
			const before = Math.max(...longs.slice(Math.max(0, i - 4), i).map((u) => u.sessions[2].km));
			// De 4,5 a 5 km es el paso mínimo: medio kilómetro
			assert.ok(longs[i].sessions[2].km <= Math.max(before * 1.1, before + 0.5) + 1e-9, `${longs[i].id}: ${before} → ${longs[i].sessions[2].km}`);
		}
	}
});

test('pasa por 30 minutos, 5 km y 10 km, y acaba en la media', () => {
	assert.deepEqual(UNITS.filter((u) => u.goal).map((u) => u.goal), ['30 minutos seguidos', '5 km', '10 km', 'Media maratón']);
	assert.equal(new Set(UNITS.map((u) => u.id)).size, UNITS.length);
	assert.equal(sessionTitle(UNITS[0].sessions[0]), '8 × 1 min');
	assert.equal(sessionTitle(UNITS[2].sessions[0]), '1,5 + 3 + 1,5 + 3 min');
	assert.equal(totalMinutes(UNITS[8].sessions[0]), 40);
	// 5 andando + 8 × (1 corriendo y 2 andando) + 5 andando
	assert.equal(totalMinutes(UNITS[0].sessions[0]), 34);
});

test('con carrera lejos, sobra tiempo y se mantiene; la última semana es la de la carrera', () => {
	const c = cfg({ race: '2027-10-24' });
	const w = buildPlan(c);
	assert.equal(w.length, 42);
	assert.equal(w.filter((x) => x.extra === 'mantener').length, 42 - weeksNeeded('cero'));
	assert.equal(sessionDates(w[w.length - 1], c)[2], '2027-10-24');
	assert.equal(weeksShort(w, c.race), 0);
	w.forEach((x, i) => assert.equal(x.monday, addDays(c.start, i * 7)));
});

test('empezar un sábado: esa semana es de prueba y el plan cuenta desde el lunes', () => {
	const c = cfg({ start: '2026-12-26', race: '2027-10-24' });
	const w = buildPlan(c);
	assert.deepEqual(w.slice(0, 2), [{ monday: '2026-12-21', unit: 'c1', extra: 'probar' }, { monday: '2026-12-28', unit: 'c1' }]);
	assert.equal(sessionDates(w[0], c)[2], '2026-12-26');
	assert.equal(w.at(-1)!.monday, '2027-10-18');
	assert.equal(replan(w, '2027-11-28', '2026-12-26')[1].unit, 'c1');
	// La semana de después de la de prueba no se riñe
	assert.equal(adviceFor([], w, '2026-12-29'), null);
});

test('pausar: no pierde el sitio, y si se alarga vuelve más atrás', () => {
	const race = '2027-10-24';
	const w = buildPlan(cfg({ race }));
	const from = w[5].monday;
	const units = (n: number) => resume(w, from, addDays(from, n * 7), race).slice(5, 5 + n + 1).map((x) => `${x.unit}${x.extra ? `:${x.extra}` : ''}`);
	assert.deepEqual(units(1), ['c6:pausa', 'c6']);
	assert.deepEqual(units(3), ['c6:pausa', 'c6:pausa', 'c6:pausa', 'c4']);
	assert.equal(units(12).at(-1), 'c1');
	assert.deepEqual(resume(w, from, from, race), w);
	// El margen hasta la carrera absorbe la pausa
	assert.equal(weeksShort(resume(w, from, addDays(from, 14), race), race), 0);
	// Cambiar la carrera en plena pausa retoma por donde estaba previsto
	const r = resume(w, from, addDays(from, 21), race);
	assert.equal(replan(r, null, addDays(from, 8))[7].unit, r[7].unit);
	assert.equal(adviceFor([], r, addDays(from, 23)), null);
});

test('con carrera demasiado pronto no se comprime: se avisa', () => {
	const w = buildPlan(cfg({ race: '2027-04-25' }));
	assert.equal(w.length, weeksNeeded('cero'));
	assert.equal(weeksShort(w, '2027-04-25'), daysBetween('2027-04-19', w[w.length - 1].monday) / 7);
	assert.ok(weeksShort(w, '2027-04-25') > 0);
});

test('repetir una semana gasta margen y no toca lo pasado', () => {
	const race = '2027-10-24';
	const w = buildPlan(cfg({ race }));
	const r = repeatWeek(w, race, '2027-01-20');
	assert.equal(r.length, w.length);
	assert.deepEqual(r.slice(0, 3), w.slice(0, 3));
	assert.deepEqual(r[3], { monday: '2027-01-25', unit: 'c3', extra: 'repetir' });
	assert.equal(r[4].unit, 'c4');
	// Sin fecha de carrera, el plan se alarga una semana
	const free = buildPlan(cfg());
	assert.equal(repeatWeek(free, null, '2027-01-20').length, free.length + 1);
});

test('repetir sin margen deja ver que ya no se llega', () => {
	const last = buildPlan(cfg()).at(-1)!.monday;
	const race = addDays(last, 6);
	const w = buildPlan(cfg({ race }));
	assert.equal(weeksShort(w, race), 0);
	assert.equal(weeksShort(repeatWeek(w, race, '2027-02-03'), race), 1);
});

test('cambiar la carrera a mitad conserva la semana en curso y sigue por la siguiente', () => {
	const w = buildPlan(cfg());
	const r = replan(w, '2027-11-28', '2027-03-10');
	assert.deepEqual(r.slice(0, 10), w.slice(0, 10));
	assert.equal(r[10].unit, w[10].unit);
	assert.equal(weeksShort(r, '2027-11-28'), 0);
	assert.equal(r.at(-1)!.monday, '2027-11-22');
	// Antes de empezar se puede cambiar entero
	assert.equal(replan(w, '2027-11-28', '2026-12-24')[0].monday, '2027-01-04');
});

test('la larga va en su día aunque no sea el último', () => {
	assert.deepEqual(sessionDates({ monday: '2027-01-04', unit: 'k2' }, cfg({ days: [1, 3, 6], long: 3 })), ['2027-01-05', '2027-01-10', '2027-01-07']);
});

test('cada carrera cae en la salida de su día o en la primera libre', () => {
	const dates = ['2027-01-05', '2027-01-07', '2027-01-09'];
	const slots = (...days: string[]) => place(days.map((date) => run({ date })), '2027-01-04', dates).map((r) => r.slot);
	assert.deepEqual(slots('2027-01-07'), [1]);
	assert.deepEqual(slots('2027-01-06', '2027-01-07'), [0, 1]);
	assert.deepEqual(slots('2027-01-05', '2027-01-06', '2027-01-07', '2027-01-09', '2027-01-12'), [0, null, 1, 2]);
});

test('el ritmo sale de tus carreras, no de una sola', () => {
	const r = [run({ km: 5, minutes: 35 }), run({ km: 4, minutes: 32 })];
	assert.equal(paceOf(r), null);
	assert.equal(paceOf([...r, run({ km: 3, minutes: 22.5 })]), 7.5);
});

test('consejos: el dolor manda; una semana floja se dice sin reñir', () => {
	const w = buildPlan(cfg());
	assert.equal(adviceFor([run({ date: '2027-01-07', feel: 'molestias', monday: '2027-01-04', slot: 1 })], w, '2027-01-12')?.kind, 'molestias');
	assert.equal(adviceFor([run({ monday: '2027-01-04', slot: 0 })], w, '2027-01-12')?.kind, 'floja');
	assert.equal(adviceFor([], w, '2027-01-05'), null);
	const ok = [0, 1, 2].map((slot) => run({ date: addDays('2027-01-05', slot * 2), monday: '2027-01-04', slot, feel: slot ? 'dura' : 'bien' }));
	assert.equal(adviceFor(ok, w, '2027-01-12')?.kind, 'dura');
});

test('openGym: saca kilómetros y minutos de una carrera y no confunde el gym', () => {
	const w = (exercises: unknown[], durationMin = 40) => ({ type: 'workout.finished', data: { workout: { date: '2027-01-05', durationMin, exercises } } });
	assert.deepEqual(parseGymRun(w([{ name: 'run', sets: [{ minutes: 30, distanceKm: 4.2 }] }])), { onlyRun: true, km: 4.2, minutes: 30 });
	assert.deepEqual(parseGymRun(w([{ name: 'Correr', sets: [{ minutes: 30, speedKmh: 8 }] }])), { onlyRun: true, km: 4, minutes: 30 });
	// Diez minutos de cinta antes de las pesas: hay carrera, pero el entreno es de gym
	assert.equal(parseGymRun(w([{ name: 'treadmill', sets: [{ minutes: 10 }] }, { name: 'squat', sets: [{ reps: 8 }] }]))?.onlyRun, false);
	assert.equal(parseGymRun(w([{ name: 'medicine ball chest push with run release', sets: [{ reps: 8 }] }, { name: 'crunch', sets: [{ reps: 8 }] }])), null);
	for (const name of ['stationary bike run v. 3', 'high knee run', 'walking on treadmill', 'wheel run']) assert.equal(parseGymRun(w([{ name, sets: [{ minutes: 20 }] }])), null, name);
	for (const name of ['run on treadmill', 'run (equipment)', 'short stride run', 'Carrera suave']) assert.equal(parseGymRun(w([{ name, sets: [{ minutes: 20 }] }]))?.minutes, 20, name);
	assert.equal(parseGymRun({ value: 1 }), null);
});

test('el reloj y openGym el mismo día son una sola carrera, con los kilómetros de quien los tenga', () => {
	assert.deepEqual(mergeRun(null, { km: null, minutes: 34 }), { km: null, minutes: 34 });
	assert.deepEqual(mergeRun({ km: null, minutes: 36 }, { km: 3.2, minutes: 34 }), { km: 3.2, minutes: 36 }, 'el reloj midió más: se suman los km');
	assert.deepEqual(mergeRun({ km: 3.2, minutes: 34 }, { km: null, minutes: 36 }), { km: 3.2, minutes: 36 });
	assert.equal(mergeRun({ km: 3.2, minutes: 36 }, { km: 3, minutes: 34 }), null);
	assert.equal(mergeRun({ km: null, minutes: 36 }, { km: null, minutes: 6 }), null);
});
