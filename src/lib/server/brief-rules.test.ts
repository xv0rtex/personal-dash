// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Tests de lo concreto del resumen del día: qué sale con hora, qué va a lo pendiente y el texto en partes
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { briefText, buildBrief, type BriefInput } from './brief-rules.ts';
import { splitSummary } from '../summary.ts';

const base: BriefInput = { now: { date: '2026-12-24', hour: 10, minute: 0 }, events: [], trip: null, todos: [], deadlines: [], habits: [], down: [], importantMail: 0 };
const ev = (id: string, title: string, a: string, b: string, day = '2026-12-24') => ({ id, title, start: `${day}T${a}:00+01:00`, end: `${day}T${b}:00+01:00`, allDay: false, location: null });
const dl = (o: Partial<BriefInput['deadlines'][number]>) => ({ key: 'proj:1', date: '2026-12-24', time: null, title: 'TFG', kind: 'project', project: 'TFG', project_id: 1, behind: false, ...o });

test('ordena por hora y marca lo pasado', () => {
	const b = buildBrief({ ...base, events: [ev('c', 'Dentista', '17:30', '18:15'), ev('a', 'Gym', '07:45', '08:25'), ev('b', 'Reunión', '09:30', '10:30'), ev('d', 'Cena', '21:00', '23:00')] });
	assert.deepEqual(b.rows.map((r) => [r.time, r.title, r.past]), [['07:45', 'Gym', true], ['09:30', 'Reunión', false], ['17:30', 'Dentista', false], ['21:00', 'Cena', false]]);
	assert.ok(!briefText(b).includes('Gym'), 'lo pasado no va en el texto');
});

test('un traslado sale una vez, con la hora de salir', () => {
	const b = buildBrief({ ...base, now: { ...base.now, hour: 6 }, events: [ev('t', 'Oficina', '09:00', '17:00')], trip: { date: '2026-12-24', legs: [{ id: 't', to_label: 'la oficina', leave: '08:10', arrive_time: '09:00', mode: 'Moto' }] } });
	assert.deepEqual(b.rows.map((r) => [r.time, r.title, r.sub]), [['08:10', 'Sal hacia la oficina', 'Moto, llegas a las 09:00']]);
});

test('un examen con hora que ya está en la agenda no se repite', () => {
	const exam = dl({ key: 'cal:x', time: '12:00', title: 'Redes', kind: 'exam', project_id: null });
	const b = buildBrief({ ...base, events: [ev('x', 'Redes', '12:00', '14:00')], deadlines: [exam] });
	assert.equal(b.rows.length, 1);
	assert.equal(b.watch.length, 0);
	assert.equal(buildBrief({ ...base, deadlines: [exam] }).rows[0].sub, 'Examen');
});

test('por la tarde, sin nada más hoy, enseña mañana; por la mañana no', () => {
	const events = [ev('a', 'Gym', '07:45', '08:25'), ev('m', 'Médico', '09:00', '09:30', '2026-12-25')];
	assert.equal(buildBrief({ ...base, events }).day, 'today');
	const b = buildBrief({ ...base, now: { ...base.now, hour: 20 }, events });
	assert.equal(b.day, 'tomorrow');
	assert.deepEqual(b.rows.map((r) => [r.title, r.past]), [['Médico', false]]);
});

test('lo pendiente: lo de hoy primero y los recordatorios atrasados, juntos', () => {
	const b = buildBrief({
		...base,
		todos: [{ summary: 'Factura', due: '2026-12-22' }, { summary: 'Pilas', due: '2026-12-24T09:00:00+01:00' }, { summary: 'Abono', due: '2026-12-24' }, { summary: 'Llamar', due: '2026-12-24T18:00:00+01:00' }, { summary: 'Sin fecha', due: null }],
		deadlines: [dl({}), dl({ key: 'proj:2', date: '2026-12-29', title: 'Lejos' }), dl({ key: 'proj:3', date: '2026-12-29', title: 'Justo', behind: true })],
		habits: [{ name: 'Leer', streak: 12, weekly: null }, { name: 'Guitarra', streak: 3, weekly: null }],
		down: ['jellyfin']
	});
	assert.deepEqual(b.watch.map((w) => [w.text, w.note]), [
		['TFG', 'Entrega hoy'],
		['jellyfin', 'No responde'],
		['Abono', 'Recordatorio para hoy'],
		['Justo', 'Entrega en 5 días y vas tarde'],
		['Factura y Pilas', '2 recordatorios atrasados'],
		['Leer y Guitarra', 'Hábitos de hoy · Leer lleva 12 días de racha']
	]);
	assert.deepEqual(b.rows.map((r) => r.title), ['Llamar'], 'el que tiene hora va con la agenda');
});

test('lo de varios días sale mientras dura y no el día que acaba', () => {
	const trip = { id: 'v', title: 'Asturias', start: '2026-12-23', end: '2026-12-25', allDay: true, location: null };
	assert.equal(buildBrief({ ...base, events: [trip] }).rows.length, 1);
	assert.equal(buildBrief({ ...base, now: { ...base.now, date: '2026-12-25' }, events: [trip] }).rows.length, 0);
});

test('el texto se parte en titular, detalle y cerebro', () => {
	assert.deepEqual(splitSummary('Hoy **a las 9** tienes médico.\n\nSal con tiempo.\n\nEn tu cerebro desde ayer: TFG.'), { headline: 'Hoy **a las 9** tienes médico.', body: 'Sal con tiempo.', brain: 'En tu cerebro desde ayer: TFG.' });
	const old = splitSummary('Día tranquilo: la **reunión a las 9:30** y poco más. Tienes pendiente el abono.');
	assert.deepEqual([old.headline, old.body], ['Día tranquilo: la **reunión a las 9:30** y poco más.', 'Tienes pendiente el abono.']);
	assert.equal(splitSummary('Uno **dos. Tres** cuatro.').headline, 'Uno **dos. Tres** cuatro.', 'no corta una negrita');
	const long = 'palabra '.repeat(40).trim();
	assert.deepEqual([splitSummary(long).headline, splitSummary(long).body], ['', long]);
});
