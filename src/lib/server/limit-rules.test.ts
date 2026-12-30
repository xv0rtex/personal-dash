// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alive, parseLimits, pressure } from './limit-rules.ts';

const NOW = 1_800_000_000_000;
const H = 3_600_000;
const D = 24 * H;
const sec = (ms: number) => Math.round(ms / 1000);
const info = (s: number, w: number, weekLeft = 3 * D) => ({ status: 'allowed', unifiedWindows: { five_hour: { utilization: s, resetsAt: sec(NOW + 2 * H) }, seven_day: { utilization: w, resetsAt: sec(NOW + weekLeft) } } });

test('lee lo que manda Claude Code', () => {
	const l = parseLimits(info(0.37, 0.21), NOW)!;
	assert.equal(l.session!.used, 0.37);
	assert.equal(l.week!.resetsAt, NOW + 3 * D);
	assert.equal(parseLimits({ status: 'allowed' }, NOW), null);
	assert.equal(parseLimits(null, NOW), null);
	assert.equal(parseLimits({ unifiedWindows: { five_hour: { utilization: 'x', resetsAt: 1 } } }, NOW), null);
});

test('una ventana reiniciada no cuenta', () => {
	const l = parseLimits(info(0.99, 0.1), NOW)!;
	assert.equal(pressure(l, NOW), 'justo');
	assert.equal(pressure(l, NOW + 3 * H), 'bien');
	assert.equal(alive(l.session, NOW + 3 * H), null);
});

test('la semana, según el ritmo', () => {
	assert.equal(pressure(parseLimits(info(0.1, 0.6, 6 * D), NOW), NOW), 'justo');
	assert.equal(pressure(parseLimits(info(0.1, 0.6, 2 * D), NOW), NOW), 'bien');
	assert.equal(pressure(parseLimits(info(0.1, 0.92, 0.2 * D), NOW), NOW), 'justo');
	assert.equal(pressure(parseLimits(info(0.1, 1, D), NOW), NOW), 'agotado');
	assert.equal(pressure(null, NOW), 'bien');
});
