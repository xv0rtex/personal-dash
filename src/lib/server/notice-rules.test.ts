// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Tests de las reglas de los avisos: reparto, horas de silencio y reintentos
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canWait, inQuiet, nextRetry, pushReason, quietEnd, route } from './notice-rules.ts';
import { localToDate } from '#lib/time.ts';

const night = { enabled: true, from: '23:00', to: '08:00' };
const at = (d: string, t: string) => localToDate(d, t);

test('reparto: todo a la app, y lo crítico además a Telegram', () => {
	assert.deepEqual(route({}, ['app', 'telegram']), ['app']);
	assert.deepEqual(route({ important: true }, ['app', 'telegram']), ['app', 'telegram']);
	assert.deepEqual(route({}, ['app', 'telegram', 'ha']), ['app', 'ha']);
	assert.deepEqual(route({}, ['telegram']), ['telegram'], 'sin la app, todo por Telegram');
	assert.deepEqual(route({ important: true }, ['app']), ['app'], 'sin Telegram, por la app');
});

test('horas de silencio, cruzando la medianoche y sin cruzarla', () => {
	assert.equal(inQuiet(night, at('2026-12-22', '23:00')), true);
	assert.equal(inQuiet(night, at('2026-12-22', '03:00')), true);
	assert.equal(inQuiet(night, at('2026-12-22', '08:00')), false);
	assert.equal(inQuiet(night, at('2026-12-22', '22:59')), false);
	assert.equal(inQuiet({ enabled: true, from: '14:00', to: '16:00' }, at('2026-12-22', '15:00')), true);
	assert.equal(inQuiet({ ...night, enabled: false }, at('2026-12-22', '03:00')), false);
	assert.equal(inQuiet({ enabled: true, from: '08:00', to: '08:00' }, at('2026-12-22', '08:00')), false, 'un tramo vacío no silencia todo el día');
});

test('el silencio acaba esa mañana o la siguiente, también con el cambio de hora', () => {
	assert.equal(quietEnd(night, at('2026-12-22', '23:30')), at('2026-12-23', '08:00').getTime());
	assert.equal(quietEnd(night, at('2026-12-23', '01:00')), at('2026-12-23', '08:00').getTime());
	assert.equal(quietEnd(night, at('2026-03-28', '23:30')), at('2026-03-29', '08:00').getTime());
});

test('qué puede esperar al final del silencio', () => {
	assert.equal(canWait({}), true);
	for (const n of [{ important: true }, { urgent: true }, { timed: true }]) assert.equal(canWait(n), false);
	assert.equal(canWait({ important: true, hold: true }), true, 'correo importante pero no urgente');
});

test('reintentos: cada vez más espaciados y nunca después de caducar', () => {
	const now = 1_000_000;
	const far = now + 24 * 3_600_000;
	assert.deepEqual([1, 2, 3, 4, 5, 9].map((n) => (nextRetry(n, now, far)! - now) / 60_000), [1, 3, 10, 30, 60, 60]);
	assert.equal(nextRetry(3, now, now + 5 * 60_000), null);
});

test('por qué rechaza Apple una notificación', () => {
	assert.match(pushReason(403, '{"reason":"VapidPkHashMismatch"}'), /otra clave/);
	assert.match(pushReason(403, '{"reason":"BadJwtToken"}'), /ORIGIN/);
	assert.match(pushReason(410, ''), /Vuelve a activarlo/);
	assert.match(pushReason(undefined, 'getaddrinfo ENOTFOUND'), /conectar/);
	assert.match(pushReason(400, 'BadTtl'), /400/);
});
