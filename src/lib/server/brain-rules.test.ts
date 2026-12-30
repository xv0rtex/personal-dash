// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isHard, pickBrain } from './brain-rules.ts';

test('lo de cada día va con la cabeza rápida', () => {
	for (const t of ['¿Qué tengo mañana?', 'apunta leche y huevos', 'recuérdame a las 10 llamar al taller', 'hecho', 'mueve el gym al jueves a las 8', '¿a qué hora salgo el jueves?', 'apaga la luz del salón', '¿por qué calle voy al médico?'])
		assert.equal(isHard(t), false, t);
});

test('lo que pide pensar, con la grande', () => {
	for (const t of ['Organízame la semana con el examen del viernes', '¿Qué harías tú con el TFG?', 'Analiza mis gastos de este mes', 'hazme un plan para preparar la media maratón', '¿Por qué no consigo ir al gym?', 'ayúdame a decidir entre las dos ofertas', 'x'.repeat(700)])
		assert.equal(isHard(t), true, t);
});

test('el ajuste manda y, si vas justo, la rápida', () => {
	assert.equal(pickBrain('rapida', 'analiza esto', 'bien'), 'rapida');
	assert.equal(pickBrain('lista', 'hola', 'justo'), 'lista');
	assert.equal(pickBrain('auto', 'analiza esto', 'bien'), 'lista');
	assert.equal(pickBrain('auto', 'analiza esto', 'justo'), 'rapida');
});
