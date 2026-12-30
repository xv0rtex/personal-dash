// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Tests de la conversación de TARS: qué retoma, cuándo pregunta y qué se repasa
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canKnow, freshPart, parseThreads, pickThread, tired, type Asked } from './talk-rules.ts';

const TODAY = '2026-12-24';
const NOW = 1_800_000_000_000;
const D = 86_400_000;

test('los temas nuevos: fechas con sentido y, en la duda, delicado', () => {
	const t = parseThreads(
		[
			{ tema: 'Examen de Redes', pregunta: '¿Qué tal el examen?', desde: '2027-01-15', delicado: false },
			{ tema: 'Cena', pregunta: '¿Qué tal la cena?', desde: 'el viernes', delicado: false },
			{ tema: 'Médico', pregunta: '¿Qué te han dicho?', desde: '2020-01-01' }
		],
		TODAY
	);
	assert.deepEqual(t.map((x) => [x.from, x.until, x.private]), [['2027-01-15', '2027-01-22', false], ['2026-12-25', '2027-01-01', false], ['2026-12-25', '2027-01-01', true]]);
	assert.deepEqual(parseThreads([{ tema: 'x' }, null, { tema: 'y', pregunta: '¿?', desde: '2029-01-01' }], TODAY), []);
	assert.deepEqual(parseThreads('nada', TODAY), []);
});

test('retoma lo que toca: ni antes de tiempo, ni caducado, ni delicado', () => {
	const t = (id: number, from_date: string, until_date: string, p = 0) => ({ id, from_date, until_date, private: p });
	assert.equal(pickThread([t(1, '2026-12-25', '2027-01-01'), t(2, '2026-12-10', '2026-12-17'), t(3, '2026-12-20', '2026-12-27', 1)], TODAY), null);
	assert.equal(pickThread([t(1, '2026-12-23', '2026-12-30'), t(2, '2026-12-18', '2026-12-25')], TODAY)?.id, 2);
});

test('si no contestas a tres seguidas, descansa una semana', () => {
	const a = (days: number, answered = false): Asked => ({ kind: 'seguir', answered, at: NOW - days * D });
	assert.equal(tired([a(1), a(2)], NOW), false);
	assert.equal(tired([a(1), a(2), a(3)], NOW), true);
	assert.equal(tired([a(8), a(9), a(10)], NOW), false);
	assert.equal(tired([a(1), a(2, true), a(3)], NOW), false);
});

test('para conocerte, una cada tres días y solo si lo has dejado así', () => {
	const k = (days: number): Asked => ({ kind: 'conocer', answered: true, at: NOW - days * D });
	assert.equal(canKnow('conocer', [], NOW), true);
	assert.equal(canKnow('conocer', [k(2)], NOW), false);
	assert.equal(canKnow('conocer', [{ kind: 'seguir', answered: true, at: NOW - D }, k(3)], NOW), true);
	assert.equal(canKnow('seguir', [], NOW), false);
});

test('de una conversación solo se repasa lo nuevo', () => {
	const u = (content: string) => ({ role: 'user', content });
	const a = (content: string) => ({ role: 'assistant', content });
	const h = [u('hola'), a('¡hola!'), u('mañana tengo examen'), a('suerte')];
	assert.equal(freshPart(h, undefined), h);
	assert.equal(freshPart(h, 'mañana tengo examen'), null);
	assert.deepEqual(freshPart([...h, u('ya está')], 'mañana tengo examen', 1), [u('mañana tengo examen'), a('suerte'), u('ya está')]);
	assert.equal(freshPart(h, 'otra cosa'), h, 'otra conversación que empieza igual');
	assert.equal(freshPart([a('aviso')], undefined), null);
});
