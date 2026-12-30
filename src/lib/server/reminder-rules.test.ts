// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { listId, normDue } from './reminder-rules.ts';

test('fechas de aviso: solo día, con hora y como las da Home Assistant', () => {
	assert.equal(normDue('2026-12-24'), '2026-12-24');
	assert.equal(normDue('2026-12-24T10:30'), '2026-12-24T10:30');
	assert.equal(normDue('2026-12-24 10:30:00'), '2026-12-24T10:30');
	assert.equal(normDue('2026-12-24T10:30:00+01:00'), '2026-12-24T10:30');
	assert.equal(normDue('2026-07-01T08:00:00Z'), '2026-07-01T10:00');
	// Pasa de día al cambiar de zona
	assert.equal(normDue('2026-12-31T23:30:00Z'), '2027-01-01T00:30');
});

test('lo que no es una fecha no se guarda', () => {
	for (const v of [null, undefined, '', 'mañana', '2026-02-30', '2026-13-01', '2026-12-24T25:00', '2026-12-24T10:75', 5]) assert.equal(normDue(v), null);
});

test('identificadores de listas', () => {
	assert.equal(listId('Cosas de casa', []), 'todo.cosas_de_casa');
	assert.equal(listId('Año nuevo ', []), 'todo.ano_nuevo');
	assert.equal(listId('Casa', ['todo.casa', 'todo.casa_2']), 'todo.casa_3');
	assert.equal(listId('🎁', []), 'todo.lista');
});
