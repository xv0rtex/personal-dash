// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Tests de la bandeja de avisos: posponer y agrupar
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canMute, groupNotices, snoozeOptions } from './notices.ts';
import { localToDate } from './time.ts';

const at = (d: string, t: string) => localToDate(d, t).getTime();
const ops = (kind: Parameters<typeof snoozeOptions>[0], t: number) => snoozeOptions(kind, t).map((o) => o.op);

test('posponer: una hora, esta noche o mañana', () => {
	const o = snoozeOptions('disco', at('2026-12-23', '17:00'), '08:30');
	assert.deepEqual(o, [
		{ op: 'hora', at: at('2026-12-23', '18:00') },
		{ op: 'noche', at: at('2026-12-23', '21:00') },
		{ op: 'manana', at: at('2026-12-24', '08:30') }
	]);
	assert.deepEqual(ops('disco', at('2026-12-23', '20:30')), ['hora', 'manana'], 'a las 20:30 «esta noche» ya no aporta');
});

test('posponer de madrugada: «mañana» es esa misma mañana', () => {
	assert.equal(snoozeOptions('correo', at('2026-12-24', '01:30')).at(-1)!.at, at('2026-12-24', '09:00'));
});

test('un hábito no se deja para otro día, y «sal ya» no se pospone', () => {
	assert.deepEqual(ops('habito', at('2026-12-23', '18:00')), ['hora', 'noche']);
	assert.deepEqual(ops('habito', at('2026-12-23', '23:30')), []);
	assert.deepEqual(ops('salida', at('2026-12-23', '08:00')), []);
});

test('lo repetido sale una vez; lo leído, una por día', () => {
	const n = (key: string, unread: boolean, d: string, t: string) => ({ key, unread, at: at(d, t) });
	const g = groupNotices([
		n('disco', true, '2026-12-23', '18:00'),
		n('correo', true, '2026-12-23', '17:00'),
		n('disco', true, '2026-12-22', '12:00'),
		n('disco', false, '2026-12-21', '12:00'),
		n('disco', false, '2026-12-21', '09:00'),
		n('disco', false, '2026-12-20', '09:00')
	]);
	assert.deepEqual(g.map((x) => [x.last.key, x.last.unread, x.older.length]), [['disco', true, 1], ['correo', true, 0], ['disco', false, 1], ['disco', false, 0]]);
});

test('la seguridad no se puede silenciar', () => {
	assert.equal(canMute('seguridad'), false);
	assert.equal(canMute('temperatura'), true);
});
