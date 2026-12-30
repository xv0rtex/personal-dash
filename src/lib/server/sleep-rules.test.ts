// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { guessMinutes, guessNight, nightDay, parseGuess } from './sleep-rules.ts';

const at = (iso: string) => new Date(iso).getTime();

test('del atajo a la alarma: 23:52 a 7:00 son 7 h 8 min de esa mañana', () => {
	const g = guessNight(at('2027-03-15T23:52:00+01:00'), at('2027-03-16T07:00:00+01:00'));
	assert.ok(g);
	assert.equal(guessMinutes(g), 428);
	assert.equal(nightDay(new Date(g.to)), '2027-03-16');
});

test('lanzado pasada la medianoche cuenta para esa misma mañana', () => {
	const g = guessNight(at('2027-03-16T01:10:00+01:00'), at('2027-03-16T07:00:00+01:00'));
	assert.ok(g);
	assert.equal(guessMinutes(g), 350);
	assert.equal(nightDay(new Date(g.to)), '2027-03-16');
});

test('la noche del cambio de hora dura lo que dura', () => {
	const g = guessNight(at('2027-03-27T23:30:00+01:00'), at('2027-03-28T08:00:00+02:00'));
	assert.ok(g);
	assert.equal(guessMinutes(g), 450);
});

test('una siesta, una prueba o una alarma para otro día no son una noche', () => {
	assert.equal(guessNight(at('2027-03-15T16:00:00+01:00'), at('2027-03-15T16:30:00+01:00')), null);
	assert.equal(guessNight(at('2027-03-15T12:00:00+01:00'), at('2027-03-16T07:00:00+01:00')), null);
	assert.equal(guessNight(at('2027-03-16T07:00:00+01:00'), at('2027-03-15T23:00:00+01:00')), null);
});

test('lo guardado que no se entiende se ignora', () => {
	for (const raw of ['', '{', 'null', '{"from":1}']) assert.equal(parseGuess(raw), null);
	const g = { from: at('2027-03-15T23:52:00+01:00'), to: at('2027-03-16T07:00:00+01:00') };
	assert.deepEqual(parseGuess(JSON.stringify(g)), g);
});
