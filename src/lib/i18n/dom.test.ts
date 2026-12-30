// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tr, useDict } from './dom.ts';
import { EN } from './en.ts';

useDict(EN);
const same = (es: string, en: string) => assert.equal(tr(es), en);

test('las frases con trozos variables salen enteras, sin mezclar idiomas', () => {
	same('Dura 2 h 49 min y te cabe a las 21:30, según tu calendario.', 'It runs 2 h 49 min and fits at 21:30, according to your calendar.');
	same('Dura 2 h 4 min. La apuntaste el 4 de diciembre.', 'It runs 2 h 4 min. You added it on 4 December.');
	same('· 1 paso cada 2 días', '· 1 step every 2 days');
	same('Libro, terminado el 4 de diciembre', 'Book, finished on 4 December');
	same('Interstellar, Peli, 2 h 49 min', 'Interstellar, film, 2 h 49 min');
	same('Todos los días', 'Every day');
	same('1RM estimado: 63,3 kg el lun, 12 oct, 95 kg el lun, 28 dic', 'Estimated 1RM: 63,3 kg on Mon, 12 Oct, 95 kg on Mon, 28 Dec');
	same('2 de 3 esta semana · 13 semanas seguidas', '2 of 3 this week · 13 weeks in a row');
	same('jueves, 31 de diciembre: correr', 'Thursday, 31 December: run');
	same('martes, 29 de diciembre: correr y gym (hecho)', 'Tuesday, 29 December: run and gym (done)');
});

test('cantidades, días y rutas de Ajustes', () => {
	same('13 de 13', '13 of 13');
	same('mié, 23 dic · 32 de 20 min', 'Wed, 23 Dec · 32 of 20 min');
	same('de 688', 'of 688');
	same('en 2026', 'in 2026');
	same('67,4% · 3 movimientos', '67,4% · 3 transactions');
	same('X', 'W');
	same('L X V', 'M W F');
	same('Ajustes › TARS', 'Settings › TARS');
});

test('lo que escribes tú dentro de una frase se queda como está', () => {
	same('Borrar «Renovar el abono»', 'Delete “Renovar el abono”');
	same('Te queda: leer 20 min, guitarra y correr.', 'Left today: leer 20 min, guitarra and correr.');
	assert.equal(tr('Llamar al seguro por la revisión'), null);
	assert.equal(tr('Reunión de equipo'), null);
});
