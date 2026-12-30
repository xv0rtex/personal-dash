// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Tests del freno al scroll: qué cuenta como abrir la app, cuándo calla y qué propone
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { average, decide, gymIdea, habitIdea, isApp, ownIdea, pickIdea, projectIdea, question, runIdea, type Answer, type Visit } from './freno-rules.ts';

const T = 1_800_000_000_000;
const S = 1000;
const v = (answer: Answer = '', answered: number | null = null): Visit => ({ at: T, answer, answered_at: answered });

test('la primera vez cuenta y pregunta', () => assert.equal(decide(undefined, T, 10), 'nueva'));

test('al elegir «Seguir» no vuelve a preguntar hasta que pase el margen', () => {
	const last = v('sigo', T + 30 * S);
	assert.equal(decide(last, T + 31 * S, 10), 'sigue', 'volver a la app no hace bucle');
	assert.equal(decide(last, T + 10 * 60 * S, 10), 'sigue', 'el margen cuenta desde que contestas');
	assert.equal(decide(last, T + 10 * 60 * S + 30 * S, 10), 'nueva');
});

test('si te has ido y vuelves, es otra vez', () => assert.equal(decide(v('dejo', T + S), T + 5 * S, 10), 'nueva'));

test('sin contestar: el doble aviso de iOS se ignora y el reintento no cuenta doble', () => {
	assert.equal(decide(v(), T + 5 * S, 10), 'sigue');
	assert.equal(decide(v(), T + 40 * S, 10), 'repite');
	assert.equal(decide(v(), T + 90 * S, 10), 'nueva');
});

const habit = { id: 3, name: 'Lectura', kind: 'time', unit: 'min', min_goal: null, weekly: null, streak: 0, reminder_time: '22:30' };
const a = ownIdea('Salir a dar una vuelta');
const b = projectIdea(7, 'Terraza', 'Elegir la tarima');

test('va rotando y no repite la última', () => {
	assert.equal(pickIdea([b, a], [], '18:00').key, b.key);
	assert.equal(pickIdea([b, a], [b.key], '18:00').key, a.key);
	assert.equal(pickIdea([b, a], [a.key, b.key], '18:00').key, b.key);
	assert.equal(pickIdea([b], [b.key], '18:00').key, b.key);
	assert.equal(pickIdea([], [], '18:00').key, 'andar');
});

test('de noche, a dormir o algo tranquilo', () => {
	const read = habitIdea(habit, '23:40')!;
	assert.equal(pickIdea([b, a, gymIdea('18:00', '23:40'), read], [], '23:40').text, 'Son las 23:40. Deja el móvil y vete a dormir.');
	assert.equal(pickIdea([b, a, read], ['dormir'], '00:10').key, 'habito:3');
	assert.equal(pickIdea([b], ['dormir'], '05:59').key, 'dormir');
});

test('los hábitos dicen cuál falta, con cuánto basta y la racha', () => {
	assert.equal(habitIdea(habit, '12:00')!.text, 'Hoy te falta «Lectura»: lee aunque sean 2 páginas.');
	assert.equal(habitIdea({ ...habit, min_goal: 5, streak: 4 }, '12:00')!.text, 'Hoy te falta «Lectura»: con 5 min ya cuenta. Llevas 4 días seguidos.');
	assert.equal(habitIdea({ ...habit, name: 'Guitarra', kind: 'count', unit: 'acordes', min_goal: 3, reminder_time: null, weekly: 3, streak: 4 }, '12:00')!.text, 'Hoy te falta «Guitarra»: con 3 acordes ya cuenta.');
	assert.equal(habitIdea({ ...habit, name: 'Crema', reminder_time: '23:00' }, '12:00'), null);
});

test('el menú dice cuántas van y una sola cosa concreta', () => {
	assert.equal(question('instagram', 4, b), 'Es la 4.ª vez que abres Instagram hoy.\n\nAvanza 10 minutos en «Terraza». Lo siguiente es: elegir la tarima.');
	assert.equal(question('youtube', 1, a), 'Primera vez que abres YouTube hoy.\n\nMejor esto: salir a dar una vuelta.');
	assert.equal(gymIdea('18:00', '12:00').text, 'Hoy tienes gym a las 18:00. Deja la bolsa preparada.');
	assert.equal(gymIdea('07:00', '12:00').text, 'Tenías gym a las 07:00 y no consta. ¿Vas ahora?');
	assert.equal(runIdea('28 min seguidos').text, 'Hoy toca correr: 28 min seguidos. Ponte las zapatillas.');
});

test('la media no cuenta los días de antes de empezar', () => {
	const days = [0, 0, 6, 0, 3].map((n, i) => ({ date: `2027-01-0${i + 1}`, n }));
	assert.equal(average(days, '2027-01-03'), 3);
	assert.equal(average(days, '2027-01-04'), null);
	assert.equal(isApp('constructor'), false);
});
