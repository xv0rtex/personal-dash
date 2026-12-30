// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Tests de la hora de levantarse: quién manda, festivos, costumbre y el texto corto
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dayOff, isHoliday, suggestWake, usualTime, type WakeInput } from './despertar-rules.ts';
import { hhmmToMinutes, weekdayOf } from '../time.ts';

const work = ['08:00', '', '09:00', '09:00', '', '', ''];
// Lunes 11 de enero de 2027
const base: WakeInput = { date: '2027-01-11', today: '2027-01-10', work, before: 35, prep: 15, off: null, usual: null, sessions: [], events: [], workEvents: [], trips: [], exams: [], due: [], todos: [] };
const on = (o: Partial<WakeInput>) => suggestWake({ ...base, ...o });

test('con gym antes de trabajar manda el gym; sin él, el trabajo', () => {
	const s = on({ sessions: [{ title: 'Gym', start: '06:45' }] });
	assert.equal(s.time, '06:30');
	assert.equal(s.summary, 'Mañana, lunes 11: Gym a las 6:45 y trabajo a las 8:00.');
	assert.equal(s.reason, 'Te recomiendo las 6:30: tienes Gym a las 6:45. Sin traslados por la mañana, cuento con que estás en casa.');
	assert.equal(on({}).time, '07:25');
});

test('un traslado o una reunión temprana adelantan la hora; lo de la tarde, no', () => {
	assert.equal(on({ trips: [{ to: 'la oficina', leave: '07:10' }] }).time, '06:35');
	assert.equal(on({ date: '2027-01-13', workEvents: ['08:30'] }).time, '07:55');
	assert.equal(on({ events: [{ title: 'Dentista', start: '17:00' }] }).time, '07:25');
});

test('lo del trabajo cuenta para la hora sin salir en el resumen', () => {
	const s = on({ date: '2027-01-13', workEvents: ['08:30'] });
	assert.ok(!s.summary.includes('8:30'));
	assert.match(s.reason, /algo del trabajo a las 8:30/);
});

test('festivo: no cuentan ni la entrada ni la costumbre, pero sí lo que tengas', () => {
	const f = { date: '2027-01-01', off: 'festivo', usual: '07:30', workEvents: ['08:00'] };
	assert.equal(on(f).time, '09:00');
	assert.match(on(f).summary, /viernes 1 \(festivo\): nada apuntado/);
	assert.equal(on({ ...f, sessions: [{ title: 'Gym', start: '07:45' }] }).time, '07:30');
});

test('día sin hora de entrada: la costumbre; si no la hay, la entrada más temprana', () => {
	assert.equal(on({ date: '2027-01-12', usual: '08:12' }).time, '08:10');
	const s = on({ date: '2027-01-12' });
	assert.equal(s.time, '07:25');
	assert.match(s.reason, /no sé a qué hora entras los martes/);
	assert.equal(on({ date: '2027-01-16' }).time, '09:00');
});

test('gym a las 8:00 en casa un martes sin hora de entrada: a las 7:45, aunque sueles madrugar más', () => {
	const tue = { date: '2026-12-29', today: '2026-12-29', usual: '06:00', sessions: [{ title: 'Gym', start: '08:00' }] };
	const s = on(tue);
	assert.equal(s.time, '07:45');
	assert.equal(s.reason, 'Te recomiendo las 7:45: tienes Gym a las 8:00. Sin traslados por la mañana, cuento con que estás en casa.');
	const out = on({ ...tue, trips: [{ to: 'la oficina', leave: '07:10' }] });
	assert.equal(out.time, '06:35');
	assert.equal(out.reason, 'Te recomiendo las 6:35: sales hacia la oficina a las 7:10.');
	assert.match(on({ ...tue, trips: null }).reason, /No he podido mirar los traslados/);
	assert.ok(!on({ ...tue, trips: undefined }).reason.includes('casa'));
	assert.match(on({ ...tue, trips: [{ to: 'Casa de Ana', leave: '18:00' }] }).reason, /estás en casa/);
});

test('la costumbre solo cuenta si no hay nada temprano; lo de media mañana no te deja dormir de más', () => {
	const tue = { date: '2027-01-12', usual: '07:30' };
	assert.equal(on({ ...tue, events: [{ title: 'Dentista', start: '11:30' }] }).time, '07:30');
	assert.equal(on({ ...tue, events: [{ title: 'Llamada', start: '09:30' }] }).time, '08:55');
	assert.equal(on({ ...tue, trips: [{ to: 'Uni', leave: '10:30' }] }).time, '09:55');
});

test('todas las combinaciones: siempre a tiempo para todo, y sin adelantar por costumbre', () => {
	const pre = (hm: string, lead: number) => hhmmToMinutes(hm) - lead;
	let n = 0;
	for (const date of ['2027-01-11', '2027-01-12', '2027-01-13', '2027-01-16'])
		for (const off of [null, 'festivo'])
			for (const usual of [null, '05:30', '06:00', '10:00'])
				for (const gym of [null, '06:45', '08:00', '18:00'])
					for (const leave of [null, '07:10', '10:30', '17:00'])
						for (const ev of [null, '09:00', '11:30', '20:00']) {
							const s = on({ date, off, usual, sessions: gym ? [{ title: 'Gym', start: gym }] : [], trips: leave ? [{ to: 'Uni', leave }] : [], events: ev ? [{ title: 'Cita', start: ev }] : [] });
							const at = hhmmToMinutes(s.time);
							const entry = off ? '' : work[weekdayOf(date)];
							const musts = [gym && gym < '12' ? pre(gym, 15) : null, leave && leave < '12' ? pre(leave, 35) : null, ev && ev < '12' ? pre(ev, 35) : null, entry ? pre(entry, 35) : null].filter((x) => x !== null);
							const what = JSON.stringify({ date, off, usual, gym, leave, ev, time: s.time });
							assert.ok(musts.every((m) => at <= m), `tarde: ${what}`);
							const firm = !!entry || (gym && gym < '10') || (leave && leave < '12') || (ev && ev < '10');
							if (firm) assert.ok(at > Math.min(...musts) - 5, `demasiado pronto: ${what}`);
							n++;
						}
	assert.equal(n, 2048);
});

test('el resumen se queda en lo importante y dice cuánto falta', () => {
	const s = on({
		exams: [{ title: 'Redes', start: '16:00' }],
		events: [{ title: 'Comida', start: '14:00' }, { title: 'Dentista', start: '17:30' }, { title: 'Cena', start: '21:00' }],
		todos: [{ title: 'Llamar al seguro', start: null }]
	});
	assert.equal(s.summary, 'Mañana, lunes 11: trabajo a las 8:00, Comida a las 14:00, examen de Redes a las 16:00, Dentista a las 17:30 y 2 cosas más.');
});

test('de madrugada dice «Hoy», y si falla el calendario lo dice', () => {
	const s = on({ today: base.date, events: null });
	assert.match(s.summary, /^Hoy, lunes 11: trabajo a las 8:00\. No he podido leer el calendario\.$/);
	assert.equal(s.time, '07:25');
});

test('festivos, días libres y costumbre', () => {
	for (const d of ['2027-01-01', '2027-03-25', '2027-03-26', '2026-04-03', '2027-05-02']) assert.ok(isHoliday(d), d);
	assert.ok(!isHoliday('2027-03-28') && !isHoliday('2027-01-11'));
	assert.equal(dayOff(['Vacaciones']), 'vacaciones');
	assert.equal(dayOff(['Cumple de Ana', 'Vacaciones de Ana']), null);
	assert.equal(usualTime(['07:30']), null);
	assert.equal(usualTime(['09:00', '07:30', '07:35']), '07:35');
});
