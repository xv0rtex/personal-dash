// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buckets, counterDelta, forecast, fullIn, spaceLevel, withToday, worse, writers, writtenPerDay, type DayRow } from './disk-rules.ts';

const GB = 1e9;
const day = (n: number, written: number | null, w0 = written, used = 81): DayRow => ({
	date: `2026-12-${String(n).padStart(2, '0')}`, at: Date.UTC(2026, 11, n, 22), tmin: 40, tavg: 45, tmax: 52, used, w0, written
});

test('tramos: media, mínima y máxima', () => {
	assert.deepEqual(buckets([{ at: 0, temp: 40 }, { at: 5, temp: 50 }, { at: 10, temp: 60 }], 10), [{ t: 0, v: 45, lo: 40, hi: 50 }, { t: 10, v: 60, lo: 60, hi: 60 }]);
});

test('escrito al día: el primero desde su primera lectura; un hueco o un disco nuevo no inflan el siguiente', () => {
	const r = writtenPerDay([day(1, 100 * GB, 90 * GB), day(2, 130 * GB, 101 * GB), day(6, 400 * GB, 380 * GB), day(7, 5 * GB, 2 * GB)]);
	assert.deepEqual(r.map((x) => x.bytes / GB), [10, 30, 20, 3]);
});

test('previsión con toda la vida del disco si aún no hay días guardados', () => {
	// 81 % con 162 TB en 810 días: 200 GB/día, 0,1 %/día, quedan 190 días
	const f = forecast({ used: 81, written: 162_000 * GB, hours: 810 * 24 }, [day(1, 162_000 * GB)]);
	assert.equal(f.basis, 'life');
	assert.equal(Math.round(f.perDay! / GB), 200);
	assert.equal(f.daysLeft, 190);
});

test('previsión con el ritmo reciente, que puede ser otro', () => {
	const f = forecast({ used: 81, written: 162_000 * GB, hours: 810 * 24 }, [day(1, 161_600 * GB), day(5, 162_000 * GB)]);
	assert.equal(f.basis, 'recent');
	assert.equal(Math.round(f.perDay! / GB), 100);
	assert.equal(f.daysLeft, 380);
});

test('previsión: sin datos escritos tira de las horas; sin nada, no inventa; al 100 %, cero', () => {
	assert.equal(forecast({ used: 50, written: null, hours: 2400 }, []).daysLeft, 100);
	assert.deepEqual(forecast({ used: 81, written: null, hours: null }, []), { perDay: null, basis: 'life', daysLeft: null });
	assert.equal(forecast({ used: 103, written: 1, hours: 1 }, []).daysLeft, 0);
	// Disco parado: nada escrito, no hay fecha
	assert.equal(forecast({ used: 81, written: 10 * GB, hours: 100 }, [day(1, 10 * GB), day(9, 10 * GB)]).daysLeft, null);
});

test('avisa solo cuando empeora', () => {
	const m = { used: 81, spareLow: false, critical: 0, errors: 0 };
	assert.equal(worse(m, m), null);
	assert.match(worse(m, { ...m, used: 82 })!.title, /82 %/);
	assert.equal(worse({ ...m, used: 40 }, { ...m, used: 41 }), null);
	assert.equal(worse(m, { ...m, errors: 2 })!.important, true);
	assert.equal(worse({ ...m, used: null }, m), null);
});

test('previsión: 90 TB en 9.000 horas al 60 %', () => {
	const f = forecast({ used: 60, written: 90_000 * GB, hours: 9000 }, []);
	assert.equal(Math.round(f.perDay! / GB), 240);
	assert.equal(f.daysLeft, 250);
});

test('mejor el ritmo desde el arranque que la media de toda la vida: 900 GB en 30 días son 5 años, no 250 días', () => {
	const f = forecast({ used: 60, written: 90_000 * GB, hours: 9000, boot: { written: 900 * GB, uptime: 30 * 86_400 } }, []);
	assert.equal(f.basis, 'boot');
	assert.equal(Math.round(f.perDay! / GB), 30);
	assert.equal(f.daysLeft, 2000);
	// Recién arrancado no dice nada
	assert.equal(forecast({ used: 60, written: 90_000 * GB, hours: 9000, boot: { written: GB, uptime: 600 } }, []).basis, 'life');
});

test('contador que se reinicia', () => {
	assert.equal(counterDelta(null, 500, 0), 0);
	assert.equal(counterDelta({ raw: 500, at: 0 }, 700, 1000), 200);
	assert.equal(counterDelta({ raw: 500, at: 0 }, 30, 1000), 30);
	assert.equal(counterDelta({ raw: 500, at: 0 }, 9000, 3 * 86_400_000), 0);
});

test('reparto: lo que no es de ninguna máquina es del servidor', () => {
	const w = writers(751 * GB, [{ id: 'guest:105', bytes: 50 * GB }, { id: 'guest:105', bytes: 28 * GB }, { id: 'swap', bytes: 7 * GB }, { id: 'guest:1', bytes: 0 }], 10);
	assert.deepEqual(w.map((x) => [x.id, Math.round((x.perDay / GB) * 10) / 10]), [['host', 66.6], ['guest:105', 7.8], ['swap', 0.7]]);
	// Si las máquinas suman más que el disco (redondeos), el servidor no sale en negativo
	assert.deepEqual(writers(1, [{ id: 'swap', bytes: 2 }], 1).map((x) => x.id), ['swap']);
});

test('hoy y media: ordena lo de hoy y no confunde «cero» con «no se sabe»', () => {
	const avg = [{ id: 'a', perDay: 9 }, { id: 'b', perDay: 2 }];
	assert.deepEqual(withToday([{ id: 'b', perDay: 5 }, { id: 'c', perDay: 1 }], avg), [{ id: 'b', today: 5, perDay: 2 }, { id: 'c', today: 1, perDay: 0 }, { id: 'a', today: 0, perDay: 9 }]);
	assert.deepEqual(withToday(null, avg).map((x) => [x.id, x.today]), [['a', null], ['b', null]]);
	assert.deepEqual(withToday([{ id: 'a', perDay: 3 }], null), [{ id: 'a', today: 3, perDay: null }]);
});

test('espacio: sube de nivel enseguida y baja con margen', () => {
	assert.deepEqual([spaceLevel(84, 0), spaceLevel(85, 0), spaceLevel(83, 85), spaceLevel(81, 85), spaceLevel(96, 85), spaceLevel(94, 95), spaceLevel(90, 95)], [0, 85, 85, 0, 95, 95, 85]);
});

test('cuándo se llena', () => {
	const at = (d: number) => d * 86_400_000;
	assert.equal(fullIn([{ at: at(0), used: 50, total: 100 }, { at: at(5), used: 60, total: 100 }]), 20);
	assert.equal(fullIn([{ at: at(0), used: 50, total: 100 }, { at: at(1), used: 60, total: 100 }]), null);
	assert.equal(fullIn([{ at: at(0), used: 60, total: 100 }, { at: at(5), used: 50, total: 100 }]), null);
	assert.equal(fullIn([]), null);
});
