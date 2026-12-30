// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { atLeast, clearPayload, livePayload, type Live } from './live-rules.ts';

test('versión de Home Assistant', () => {
	for (const v of ['2026.7', '2026.7.0', '2026.10.2', '2027.1.0', '2026.8.0b1']) assert.ok(atLeast(v, '2026.7'), v);
	for (const v of ['2026.6.4', '2025.12.1', '', 'x']) assert.ok(!atLeast(v, '2026.7'), v);
});

test('lo que recibe la app de Home Assistant', () => {
	const l: Live = { tag: 'vida-foco-1-abc', kind: 'foco', title: 'Foco: TFG', endsAt: 1_800_000_000_400, icon: 'mdi:target', sent: false, tries: 0 };
	const p = livePayload(l, '17:45', 'https://d.example/', '#D4F23C');
	assert.equal(p.data.live_update, true);
	assert.equal(p.data.chronometer, true);
	assert.equal(p.data.when, 1_800_000_000, 'en segundos y entero: con otra cosa, iOS la descarta');
	assert.match(p.data.tag, /^[\w-]{1,64}$/);
	assert.deepEqual(clearPayload(l.tag), { message: 'clear_notification', data: { tag: 'vida-foco-1-abc' } });
});
