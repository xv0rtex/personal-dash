// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { forgetsPermission, shouldLook } from './geo-rules.ts';

const MIN = 60_000;
const now = 1_000 * 60 * MIN;

test('recién abierta en el iPhone, no vuelve a mirar hasta las 3 h', () => {
	const at = (min: number) => shouldLook({ now, session: 0, stored: now - min * MIN, forgets: true });
	assert.equal(at(20), false);
	assert.equal(at(179), false);
	assert.equal(at(180), true);
	assert.equal(shouldLook({ now, session: 0, stored: 0, forgets: true }), true);
	assert.equal(at(-60), true);
});

test('donde el permiso se recuerda, mira siempre al abrir', () => {
	assert.equal(shouldLook({ now, session: 0, stored: now - MIN, forgets: false }), true);
});

test('con la web ya abierta, cada 10 minutos', () => {
	assert.equal(shouldLook({ now, session: now - 9 * MIN, stored: now - 9 * MIN, forgets: true }), false);
	assert.equal(shouldLook({ now, session: now - 10 * MIN, stored: now - 10 * MIN, forgets: true }), true);
});

test('reconoce iPhone y iPad, no el Mac', () => {
	const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)';
	assert.equal(forgetsPermission('Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X)', 5), true);
	assert.equal(forgetsPermission(mac, 5), true);
	assert.equal(forgetsPermission(mac, 0), false);
});
