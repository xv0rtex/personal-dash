// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { change, describe, parseWorkout, type Exercise } from './training-rules.ts';

const ex = (...sets: Exercise['sets']): Exercise => ({ id: '1', name: 'x', sets });

test('lee el entreno que manda openGym y quita el calentamiento', () => {
	const w = parseWorkout({
		type: 'workout.finished',
		data: {
			workout: {
				id: 'w1', name: 'Torso', date: '2026-12-21', durationMin: 41, unit: 'kg',
				exercises: [
					{ id: '0025', name: 'barbell bench press', sets: [{ weight: 40, reps: 10, warmup: true }, { weight: 60, reps: 8 }, { weight: 60, reps: 8 }] },
					{ id: '9', name: 'row', sets: [{ sides: { left: { weight: 20, reps: 10 }, right: { weight: 22, reps: 9 } } }] },
					{ id: '7', name: 'vacío', sets: [] }
				],
				records: [{ id: '0025', name: 'barbell bench press' }]
			}
		}
	})!;
	assert.equal(w.exercises.length, 2);
	assert.deepEqual(w.exercises[0].sets, [{ weight: 60, reps: 8 }, { weight: 60, reps: 8 }]);
	assert.deepEqual(w.exercises[1].sets, [{ weight: 22, reps: 9, total: 398 }]);
	assert.deepEqual(w.records, ['0025']);
	assert.equal(parseWorkout({ data: { workout: { id: 'x', date: 'ayer' } } }), null);
	assert.equal(parseWorkout({ value: 1 }), null);
});

test('resume las series', () => {
	assert.equal(describe(ex({ weight: 60, reps: 8 }, { weight: 60, reps: 8 }), 'kg'), '2 × 8 · 60 kg');
	assert.equal(describe(ex({ weight: 60, reps: 8 }, { weight: 62.5, reps: 6 }), 'kg'), '2 series, la mejor 62,5 kg × 6');
	assert.equal(describe(ex({ reps: 12 }, { reps: 10 }), 'kg'), '2 series, la mejor de 12');
	assert.equal(describe(ex({ seconds: 45 }, { seconds: 45 }), 'kg'), '2 × 45 s');
	assert.equal(describe(ex({ minutes: 20, km: 3 }), 'kg'), '20 min · 3 km');
});

test('compara con la última vez', () => {
	assert.deepEqual(change(ex({ weight: 62.5, reps: 6 }), ex({ weight: 60, reps: 8 }), 'kg'), { text: '+2,5 kg', up: true });
	assert.deepEqual(change(ex({ weight: 60, reps: 7 }), ex({ weight: 60, reps: 8 }), 'kg'), { text: '−1 rep.', up: false });
	assert.equal(change(ex({ weight: 60, reps: 8 }), ex({ weight: 60, reps: 8 }), 'kg'), null);
	assert.equal(change(ex({ reps: 8 }), undefined, 'kg'), null);
});
