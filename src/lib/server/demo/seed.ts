// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Modo demo: los datos de ejemplo que se guardan en la base de datos (hábitos, proyectos,
// cuentas atrás, memoria, una conversación, el repaso semanal…). Solo si está vacía.
import { db, getSetting, setSetting } from '../db';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { config, DEMO_PORT } from '../config';
import { createHabit, setLog } from '../habits';
import { addItem, createProject, updateItem, updateProject } from '../projects';
import { addNote } from '../memory';
import { addThread } from '../talk';
import { addTodo, createList } from '../reminders';
import { saveEntry } from '../diario';
import { addEvent, addGift, addPerson } from '../gifts';
import { savePlan, saveRun } from '../run';
import { mondayOf } from '../run-rules';
import { saveRoutineWeek, saveWorkout } from '../gym';
import { DEMO_ACCOUNTS } from './mail';
import { addDays, localParts, localToDate, weekdayOf } from '#lib/time.ts';

export function seedDemo() {
	if (getSetting('demo.seeded', '') === '1') return;
	// La demo no pide login: si DATA_DIR es la de un dashboard de verdad, enseñaría sus datos a cualquiera
	const { n } = db.prepare('SELECT (SELECT COUNT(*) FROM credentials) + (SELECT COUNT(*) FROM sessions) AS n').get() as { n: number };
	if (n || getSetting('setup.done', '') === '1') {
		console.error('[demo] DEMO=1 con los datos de un dashboard de verdad: no arranco. Quita DEMO del .env o usa otro DATA_DIR.');
		process.exit(1);
	}
	const today = localParts().date;
	const now = Date.now();
	const DAY = 86_400_000;

	// Sin bienvenida y con todo encendido menos lo que necesita hardware
	setSetting('setup.done', '1');
	setSetting('features', JSON.stringify({ impresora: false, altavoz: false, llamadas: false, taller: false, mac: false, apps: false, traslados: false }));
	setSetting('google.refreshToken', 'demo');
	setSetting('uni.calendarId', 'uni@demo');

	// Hábitos: se quitan los de ejemplo y se ponen estos con tres meses de historia
	db.prepare('DELETE FROM habits').run();
	const mk = (name: string, kind: 'bool' | 'count', goal: number | null, unit: string | null, days: string, weekly: number | null = null) =>
		createHabit({ name, kind, goal, unit, days, weekly, reminder_time: null, source: 'manual', source_ref: null });
	const habits: [number, number, (i: number) => number][] = [
		[mk('Fuerza', 'bool', null, null, '0100100', 2), 0.95, () => 1],
		[mk('Leer', 'count', 15, 'páginas', '1111111'), 0.9, (i) => 13 + ((i * 7) % 25)],
		[mk('Dormir 8 h', 'count', 8, 'h', '1111111'), 0.93, (i) => (i % 6 === 4 ? 6.5 : 8 + ((i * 3) % 3) / 2)],
		[mk('Guitarra', 'bool', null, null, '1111111', 4), 0.62, () => 1],
		[mk('Agua', 'count', 8, 'vasos', '1111111'), 0.86, (i) => 6 + ((i * 5) % 4)]
	];
	for (const [id, rate, val] of habits) {
		for (let i = 1; i <= 90; i++) {
			// Pseudoaleatorio pero siempre igual: mismo dibujo en cada arranque
			const r = ((id * 131 + i * 71) % 100) / 100;
			// La fuerza, solo los días que toca, para que cuadre con Entreno
			if (id === habits[0][0] && ![1, 4].includes(weekdayOf(addDays(today, -i)))) continue;
			if (r < rate || i <= 3) setLog(id, addDays(today, -i), val(i));
		}
	}
	setLog(habits[2][0], today, 8);

	// Entreno: siete semanas de plan y los últimos entrenos de fuerza
	const monday = mondayOf(today);
	savePlan({ start: addDays(monday, -49), level: '5k', days: [0, 2, 6], long: 6, race: addDays(monday, 41 * 7 + 6), raceName: 'Media de la Ribera' });
	for (let w = 7; w >= 0; w--)
		for (const [k, d] of [0, 2, 6].entries()) {
			const date = addDays(monday, d - w * 7);
			if (date >= today || (w * 3 + k) % 8 === 5) continue;
			const minutes = 32 + (7 - w) * 2 + (k === 2 ? 8 : 0);
			saveRun({ date, km: Math.round((minutes / 6.4) * 10) / 10, minutes, feel: k === 2 && w % 3 === 0 ? 'dura' : 'bien' });
		}
	saveRoutineWeek(['', 'Cuerpo entero A', '', '', 'Cuerpo entero B', '', '']);
	const sets = (weight: number, reps: number, n = 4) => Array.from({ length: n }, () => ({ weight, reps }));
	const plank = { id: 'plank', name: 'Plancha', sets: [{ seconds: 45 }, { seconds: 45 }, { seconds: 40 }] };
	for (let w = 11; w >= 0; w--)
		for (const [k, d] of [1, 4].entries()) {
			const date = addDays(monday, d - w * 7);
			if (date > today || (date === today && k > 0) || (w * 2 + k) % 11 === 4) continue;
			const up = Math.floor((11 - w) / 2) * 2.5;
			const dip = w % 4 === 1 ? 1 : 0;
			saveWorkout({
				id: `demo-${w}-${k}`,
				date,
				name: ['Cuerpo entero A', 'Cuerpo entero B'][k],
				minutes: 40 + ((w * 5 + k * 3) % 12),
				unit: 'kg',
				records: w === 0 ? [['goblet'], ['remo']][k] : [],
				exercises: [
					[{ id: 'goblet', name: 'Sentadilla con mancuerna', sets: sets(14 + up, 12 - dip, 3) }, { id: 'press', name: 'Press con mancuernas', sets: sets(10 + Math.floor(up / 5) * 2, 10, 3) }, { id: 'puente', name: 'Puente de glúteo', sets: sets(20 + up, 12, 3) }, plank],
					[{ id: 'remo', name: 'Remo con mancuerna', sets: sets(12 + up, 10 - dip, 3) }, { id: 'zancada', name: 'Zancadas', sets: sets(8 + Math.floor(up / 5) * 2, 12, 3) }, { id: 'ohp', name: 'Press militar', sets: sets(7 + Math.floor(up / 5), 10, 3) }, { id: 'curl', name: 'Curl de bíceps', sets: sets(6 + Math.floor(up / 5), 12, 3) }]
				][k]
			});
		}

	// Recordatorios
	const tareas = createList('Tareas');
	addTodo(tareas, 'Renovar el abono de transporte', today);
	addTodo(tareas, 'Pedir cita para la revisión de la vista', `${addDays(today, 1)}T10:00`);
	addTodo(tareas, 'Devolver los libros de la biblioteca', addDays(today, -1));
	addTodo(tareas, 'Buscar alojamiento en Granada', addDays(today, 3));
	addTodo(tareas, 'Comprar regalo para mamá');
	const casa = createList('Casa');
	addTodo(casa, 'Cambiar el filtro de la campana', addDays(today, 5));
	addTodo(casa, 'Regar las plantas');

	// Proyectos
	const p1 = createProject({ title: 'Huerto en la terraza', status: 'progress', area: 'personal', size: 'm', tags: ['casa'], due_date: addDays(today, 18), notes: 'Cuatro jardineras con riego: tomates, lechugas y aromáticas. Presupuesto máximo: 150 €.' });
	const s1 = ['Medir y decidir dónde da el sol', 'Comprar las jardineras', 'Elegir las plantas', 'Llenarlas de sustrato', 'Montar el riego por goteo', 'Plantar'].map((t, i) =>
		addItem(p1.id, 'step', t, i >= 2 ? addDays(today, 3 + i * 3) : null)
	);
	updateItem(s1[0].id, { done: true });
	updateItem(s1[1].id, { done: true });
	addItem(p1.id, 'log', 'Ya están las cuatro jardineras en casa (62 €). Caben justas al lado de la barandilla.');
	updateProject(p1.id, { next_step: 'Elegir las plantas' });

	const p2 = createProject({ title: 'Preparar el examen de Estadística', status: 'progress', area: 'uni', size: 'm', tags: ['estadística'], due_date: addDays(today, 9), source_ref: `cal:uni-${addDays(today, 9)}-0900`, notes: 'Entran los temas 1 a 6. Flojeo en los contrastes de hipótesis.' });
	const s2 = ['Resumen de los temas 1 a 6', 'Dos exámenes de otros años', 'Problemas de contrastes', 'Repasar el formulario'].map((t) => addItem(p2.id, 'step', t));
	updateItem(s2[0].id, { done: true });
	updateProject(p2.id, { next_step: 'Dos exámenes de otros años' });

	const p3 = createProject({ title: 'Álbum de fotos para mis padres', status: 'waiting', area: 'personal', size: 's', tags: ['regalo'], notes: 'Un libro con fotos de los últimos treinta años. Esperando las que tiene mi tía.' });
	addItem(p3.id, 'step', 'Pedirle a mi tía sus fotos');
	addItem(p3.id, 'step', 'Elegir las cincuenta mejores');
	addItem(p3.id, 'log', 'Le escribí el martes: dice que me las manda el fin de semana.');

	const p4 = createProject({ title: 'Restaurar la bici de la abuela', status: 'idea', area: 'personal', size: 'm', tags: ['manualidades'], notes: 'Lijar, pintar y cambiar cables y frenos. Mirar si se encuentran piezas.' });
	const p5 = createProject({ title: 'Aprender cinco canciones para el ensayo', status: 'idea', area: 'personal', size: 's', tags: ['guitarra'], notes: 'Dos lentas y tres movidas. Empezar por la que ya medio sale.' });
	createProject({ title: 'Viaje a Praga en primavera', status: 'idea', area: 'personal', size: 's', tags: ['viajes'] });
	const p7 = createProject({ title: 'Ordenar el trastero', status: 'done', area: 'personal', size: 's', tags: ['casa'] });
	addItem(p7.id, 'log', 'Tres viajes al punto limpio y dos cajas para donar. Ya se puede entrar.');

	// La uni y el trabajo, cada uno en su pestaña
	const u1 = createProject({ title: 'Trabajo de Ecología: aves del río', status: 'progress', area: 'uni', size: 'l', tags: ['ecología'], due_date: addDays(today, 16), notes: 'En grupo de tres. Quince páginas y una presentación de diez minutos.' });
	const su = ['Elegir los tres puntos de observación', 'Dos salidas a contar aves', 'Tablas y gráficas', 'Redactar', 'Preparar la presentación'].map((t, i) => addItem(u1.id, 'step', t, i === 2 ? addDays(today, 6) : null));
	updateItem(su[0].id, { done: true });
	updateItem(su[1].id, { done: true });
	updateProject(u1.id, { next_step: 'Tablas y gráficas' });
	createProject({ title: 'Prácticas de laboratorio', status: 'waiting', area: 'uni', size: 's', tags: ['ecología'], notes: 'Esperando la corrección de la segunda.' });
	createProject({ title: 'Elegir las optativas del próximo curso', status: 'idea', area: 'uni', size: 's' });
	const w1 = createProject({ title: 'Club de lectura de primavera', status: 'progress', area: 'trabajo', size: 'm', tags: ['librería'], due_date: addDays(today, 21), notes: 'Seis sesiones, los miércoles por la tarde. Aforo: veinte personas.' });
	const sw = ['Elegir los seis libros', 'Cerrar las fechas', 'Cartel y publicaciones', 'Abrir la inscripción'].map((t) => addItem(w1.id, 'step', t));
	updateItem(sw[0].id, { done: true });
	updateProject(w1.id, { next_step: 'Cerrar las fechas' });
	createProject({ title: 'Inventario de la sección infantil', status: 'idea', area: 'trabajo', size: 'm', tags: ['librería'], notes: 'Mejor un lunes, que hay menos gente.' });

	// Para que el seguimiento y «parado» tengan algo que enseñar
	db.prepare('UPDATE projects SET created_at = ?, updated_at = ? WHERE id IN (?, ?)').run(now - 26 * DAY, now - 21 * DAY, p4.id, p5.id);
	db.prepare('UPDATE projects SET created_at = ?, started_at = ? WHERE id IN (?, ?, ?, ?)').run(now - 20 * DAY, now - 20 * DAY, p1.id, p2.id, u1.id, w1.id);
	db.prepare('UPDATE projects SET follow_note = ?, follow_said_at = ?, follow_until = ? WHERE id = ?').run('La empiezo cuando acabe los exámenes', now - 3 * DAY, addDays(today, 10), p4.id);

	// Correo: dos cuentas de ejemplo (los mensajes salen de demo/mail.ts)
	const ma = db.prepare('INSERT INTO mail_accounts (name, email, kind, host, port, security, username, secret, color, position, created_at, last_ok) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)');
	DEMO_ACCOUNTS.forEach((a, i) => ma.run(a.name, a.email, 'imap', 'demo', 993, 'tls', a.email, '', a.color, i, now, now));

	// Cuentas atrás
	const cd = db.prepare('INSERT INTO countdowns (label, date) VALUES (?, ?)');
	cd.run('Escapada a Granada', addDays(today, 12));
	cd.run('Fin de exámenes', addDays(today, 24));
	cd.run('Vacaciones', addDays(today, 38));

	// Memoria
	for (const [t, topic] of [
		['Estudia Ciencias Ambientales y trabaja a media jornada en una librería', 'tu'],
		['Prefiere estudiar por la tarde, en la biblioteca', 'uni'],
		['En la librería abre los lunes y los jueves', 'trabajo'],
		['Es vegetariano entre semana', 'preferencias'],
		['Su hermana Lucía cumple años el 3 de marzo', 'personas']
	] as const)
		addNote(t, topic, 'chat');

	// De qué habéis hablado y lo que se le ha quedado para otro día
	const tk = db.prepare('INSERT INTO talks (key, source, at, summary, private) VALUES (?,?,?,?,?)');
	tk.run('demo:1', 'telegram', now - 0.2 * DAY, 'Contó que el huerto de la terraza va bien y que duda entre tomates normales o cherry. Le tiran más los cherry, que necesitan menos sitio.', 0);
	tk.run('demo:2', 'chat', now - 1.1 * DAY, 'Repasó cómo lleva Estadística: los problemas de probabilidad le salen y los contrastes le agobian. Quiere hacer dos cada tarde hasta el examen.', 0);
	tk.run('demo:3', 'telegram', now - 3.3 * DAY, 'Habló de la escapada a Granada: prefiere andar y comer bien antes que llenar el día de visitas.', 0);
	addThread({ kind: 'seguir', topic: 'Concierto con el grupo', question: '¿Qué tal el ensayo? ¿Ya sabéis qué vais a tocar?', from: today, until: addDays(today, 7), private: false });
	addThread({ kind: 'seguir', topic: 'Examen de Estadística', question: '¿Cómo ha ido el examen? ¿Y los contrastes?', from: addDays(today, 10), until: addDays(today, 17), private: false });

	// Fuentes de noticias generales
	db.prepare('DELETE FROM feeds').run();
	const f = db.prepare('INSERT INTO feeds (name, url, category) VALUES (?,?,?)');
	const rss = `http://127.0.0.1:${DEMO_PORT}/rss`;
	f.run('El Diario de Ejemplo', `${rss}/actualidad`, 'actualidad');
	f.run('Tecnología Hoy', `${rss}/tecnologia`, 'tecnología');
	f.run('Seguridad al Día', `${rss}/ciber`, 'ciber');

	// Servicios vigilados
	try {
		const s = db.prepare('INSERT INTO services (name, url, created_at) VALUES (?,?,?)');
		s.run('Wikipedia', 'https://es.wikipedia.org', now);
		s.run('Open-Meteo', 'https://open-meteo.com', now);
	} catch {
		/* otra forma de tabla: sin servicios de ejemplo */
	}

	// Dos meses de historial del NVMe
	const dt = db.prepare('INSERT OR IGNORE INTO disk_temps (disk, at, temp) VALUES (?,?,?)');
	const dd = db.prepare('INSERT OR IGNORE INTO disk_days (disk, date, at, tmin, tmax, tsum, n, used, w0, written) VALUES (?,?,?,?,?,?,?,?,?,?)');
	const nvme = 'nvme0n1:Crucial P3 1TB';
	const wave = (t: number) => 47 + 4 * Math.sin((t / DAY) * 2 * Math.PI - 2) + 2 * Math.sin(t / 5.1e6) + (new Date(t).getUTCHours() === 2 ? 11 : 0);
	for (let t = Math.floor((now - 30 * DAY) / 3e5) * 3e5; t < now; t += 3e5) dt.run(nvme, t, Math.round(wave(t)));
	let total = 228e12;
	for (let i = 0; i < 60; i++) {
		const w = (260 + 190 * Math.abs(Math.sin(i * 1.7))) * 1e9;
		dd.run(nvme, addDays(today, -i), now - i * DAY, 41, 59 + (i % 4), 48 * 288, 288, i < 14 ? 38 : i < 45 ? 37 : 36, total - w, total);
		total -= w;
	}
	const il = db.prepare('INSERT OR IGNORE INTO io_last (disk, source, raw, at, since) VALUES (?,?,?,?,?)');
	const io = db.prepare('INSERT OR IGNORE INTO io_days (disk, source, date, bytes) VALUES (?,?,?,?)');
	const sda = 'sda:Toshiba N300 4TB';
	for (const [disk, source, gb] of [
		[nvme, '*', 380], [nvme, 'guest:105', 151], [nvme, 'guest:102', 46], [nvme, 'guest:103', 20], [nvme, 'guest:100', 12], [nvme, 'swap', 4],
		[sda, '*', 71], [sda, 'guest:102', 52],
		['host', 'pvescheduler', 104], ['host', 'pve-cluster', 7.6], ['host', 'systemd-journald', 2.1], ['host', 'pvestatd', 0.9]
	] as const) {
		// Lectura vieja: la primera de verdad solo marca desde dónde se cuenta
		il.run(disk, source, 0, now - 2 * DAY, now - 30 * DAY);
		for (let i = 0; i < 30; i++) io.run(disk, source, addDays(today, -i), Math.round(gb * (0.8 + 0.4 * Math.abs(Math.sin(i * 2.3)))) * 1e9);
	}
	const sp = db.prepare('INSERT OR IGNORE INTO space_hist (name, at, used, total) VALUES (?,?,?,?)');
	const GIB = 2 ** 30;
	for (let t = Math.floor((now - 60 * DAY) / 3.6e6) * 3.6e6; t < now; t += 3.6e6) {
		const left = (now - t) / DAY;
		// El raíz se fue llenando hasta que se limpió hace tres semanas
		sp.run('pve:/', t, Math.round((left > 21 ? 210 - (left - 21) * 1.2 : 61 - left * 0.4) * GIB), 232 * GIB);
		sp.run('pve:tank', t, Math.round((2.6 - left * 0.006) * 1024 * GIB), Math.round(3.6 * 1024 * GIB));
	}

	// Bandeja de avisos
	const nt = db.prepare("INSERT INTO notices (title, body, path, status, sent_by, kind, grp, ref, created_at, sent_at, expires_at, read_at, result) VALUES (?,?,?,'sent',?,?,?,?,?,?,?,?,?)");
	const MIN = 60_000;
	const notice = (min: number, kind: string, title: string, body: string, path: string, by: string, o: { grp?: string; ref?: object; read?: boolean; result?: string } = {}) => {
		const at = now - min * MIN;
		nt.run(title, body, path, by, kind, o.grp ?? null, o.ref ? JSON.stringify(o.ref) : null, at, at, now, o.read ? at + MIN : null, o.result ?? null);
	};
	notice(4300, 'repaso', 'Repaso de la semana', 'Has avanzado con el huerto y con Estadística. Lo que se atascó: el álbum de fotos, que sigue esperando las de tu tía.', '/repaso', 'app', { read: true });
	notice(1700, 'servicio', 'Open-Meteo vuelve a funcionar', 'Open-Meteo: caído 12 min', '/casa#servicios', 'telegram', { grp: 'servicio:2', read: true });
	notice(1712, 'servicio', 'Se ha caído Open-Meteo', 'Open-Meteo: no responde (https://open-meteo.com)', '/casa#servicios', 'telegram', { grp: 'servicio:2', read: true });
	notice(1500, 'habito', 'Hábito pendiente', 'Aún no has marcado «Leer» hoy.', '/objetivos', 'telegram', { grp: 'habito:demo', read: true, result: 'Hecho' });
	for (const [min, t] of [[290, 62], [230, 63], [170, 64], [110, 63], [50, 65]]) notice(min, 'temperatura', `Crucial P3 caliente: ${t} °C`, `Lleva ${300 - min} min por encima de 60 °C (máximo ${t} °C). No debería estar así tanto rato.`, '/casa', 'app', { grp: 'temp:nvme0' });
	notice(95, 'entrega', 'Mañana vence un paso de Trabajo de Ecología', 'Tablas y gráficas', `/proyectos/${u1.id}`, 'app');
	notice(35, 'correo', 'Importante · Personal', '', '/correo', 'telegram', { grp: 'correo:1:important' });
	notice(12, 'habito', 'Hábito pendiente', 'Aún no has marcado «Guitarra» hoy. Llevas 3 seguidos.', '/objetivos', 'telegram', { ref: { kind: 'habit', habitId: habits[3][0], date: today, name: 'Guitarra' }, grp: `habito:${habits[3][0]}:${today}` });

	// Freno al scroll: dos semanas abriendo TikTok, cada vez menos
	const op = db.prepare('INSERT INTO app_opens (app, at, idea, answer, answered_at) VALUES (?,?,?,?,?)');
	for (let i = 14; i >= 0; i--) {
		const n = Math.round(6 + i * 0.9 + 3 * Math.sin(i * 1.9));
		const start = localToDate(addDays(today, -i), '09:00').getTime();
		for (let k = 0; k < n; k++) {
			const at = start + ((k + 0.5) / n) * 14 * 3.6e6;
			if (at < now) op.run('tiktok', at, 'andar', (i * 3 + k) % 5 < 2 ? 'dejo' : 'sigo', at + 5000);
		}
	}

	// Objetivos: libros, pelis y experiencias
	const md = db.prepare('INSERT INTO media (kind, title, author, pages, page, minutes, status, rating, finished_on, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)');
	const media = (kind: string, title: string, author: string, size: number, status: string, ago: number, o: { page?: number; rating?: number } = {}) => {
		const at = now - ago * DAY;
		const book = kind === 'libro';
		md.run(kind, title, author, book ? size : null, o.page ?? 0, book ? null : size || null, status, o.rating ?? null, status === 'done' ? addDays(today, -ago) : null, at, at);
	};
	media('libro', 'El nombre de la rosa', 'Umberto Eco', 784, 'current', 2, { page: 212 });
	media('peli', 'Perfect Days', 'Wim Wenders', 124, 'pending', 60);
	media('libro', 'El infinito en un junco', 'Irene Vallejo', 452, 'pending', 5);
	media('peli', 'Aftersun', 'Charlotte Wells', 102, 'pending', 8);
	media('libro', 'Los pilares de la Tierra', 'Ken Follett', 1040, 'pending', 12);
	media('peli', 'Amélie', 'Jean-Pierre Jeunet', 122, 'pending', 20);
	media('peli', 'El viaje de Chihiro', 'Hayao Miyazaki', 125, 'pending', 31);
	media('libro', 'Nada', 'Carmen Laforet', 304, 'done', 25, { page: 304, rating: 9 });
	media('peli', 'Vidas pasadas', 'Celine Song', 106, 'done', 40, { rating: 8 });
	media('serie', 'Severance', 'Dan Erickson', 0, 'current', 6);
	media('serie', 'The Bear', 'Christopher Storer', 0, 'pending', 15);
	media('serie', 'Chernobyl', 'Craig Mazin', 0, 'done', 80, { rating: 10 });
	media('libro', 'Klara y el Sol', 'Kazuo Ishiguro', 384, 'done', 62, { page: 384, rating: 7 });
	const ex = db.prepare('INSERT INTO experiences (title, note, kind, date, end_date, done_on, created_at) VALUES (?,?,?,?,?,?,?)');
	ex.run('Noche en un refugio de montaña', 'Con Pablo y Lucía', 'Escapada', addDays(today, 32), addDays(today, 33), null, now);
	ex.run('Tocar en un bar con el grupo', null, 'Concierto', addDays(today, 45), null, null, now);
	ex.run('Ver las Perseidas lejos de la ciudad', 'Mejor en agosto', 'Plan', null, null, null, now - 4 * DAY);
	ex.run('Bajar el río en kayak', 'Medio día, con monitor', 'Deporte', null, null, null, now - 5 * DAY);
	ex.run('Praga con poco equipaje', 'Un fin de semana largo', 'Viaje', null, null, null, now - 6 * DAY);
	ex.run('Hacer pan en casa', 'Con masa madre', 'Comida', null, null, null, now - 7 * DAY);
	ex.run('Primera carrera de 10 km', null, 'Reto', addDays(today, -3), null, addDays(today, -3), now - 30 * DAY);
	ex.run('Taller de grabado', null, 'Plan', null, null, addDays(today, -20), now - 60 * DAY);
	ex.run('Noche de museo', null, 'Plan', null, null, addDays(today, -44), now - 70 * DAY);

	// Regalos: tres personas, ideas y una fecha propia
	const dm = (n: number) => addDays(today, n).slice(5);
	const marta = addPerson({ name: 'Marta', birthday: dm(18), notes: 'Le gusta la cerámica' });
	const papa = addPerson({ name: 'Papá', birthday: dm(96) });
	const leo = addPerson({ name: 'Leo', birthday: dm(41), notes: 'Cumple 6. Dinosaurios' });
	addGift({ person_id: marta.id, title: 'Taller de cerámica de un día', price: 45, occasion: 'Cumpleaños', notes: 'Hay plazas los sábados' });
	addGift({ person_id: marta.id, title: 'Libro de recetas japonesas', price: 24.9, occasion: 'Cumpleaños', status: 'comprado' });
	addGift({ person_id: papa.id, title: 'Funda para la bici', price: 32, status: 'idea' });
	addGift({ person_id: leo.id, title: 'Puzle de dinosaurios de 100 piezas', price: 15.95, occasion: 'Cumpleaños' });
	addEvent({ name: 'Aniversario de mis padres', date: dm(27) });

	// Archivos: unas notas en Markdown
	const FILES: Record<string, string> = {
		'Lista de la compra.md': '# Lista de la compra\n\n- [x] Leche\n- [x] Huevos\n- [ ] Tomates\n- [ ] Pan de molde\n- [ ] Café\n',
		'Recetas/Lentejas de la abuela.md': '# Lentejas de la abuela\n\nPara 4 personas, una hora.\n\n1. Pochar cebolla, zanahoria y pimiento.\n2. Añadir 300 g de lentejas, laurel y pimentón.\n3. Cubrir de agua y cocer 45 minutos a fuego suave.\n\n> El truco: un chorrito de vinagre al final.\n',
		'Recetas/Pasta al limón.md': '# Pasta al limón\n\nLimón, mantequilla, parmesano y agua de la cocción. Quince minutos.\n',
		'Terraza/Plantas.md': '# Huerto en la terraza\n\n| Planta | Maceta | Precio |\n| --- | --- | --- |\n| Tomate cherry | 30 l | 2,50 € |\n| Lechuga | 10 l | 1,20 € |\n| Albahaca | 5 l | 1,90 € |\n\n**Empiezo por** los cherry: dan mucho en poco sitio.\n',
		'Terraza/Medidas.txt': 'Largo: 3,20 m\nAncho: 1,10 m\nSol: de 10:00 a 15:00\n',
		'Universidad/Estadística.md': '# Estadística\n\n- [x] Temas 1 a 3\n- [x] Temas 4 a 6\n- [ ] Contrastes de hipótesis\n- [ ] Examen del año pasado\n',
		'Viajes/Praga.md': '# Praga en primavera\n\n- [ ] Puente de Carlos a primera hora\n- [ ] Atardecer en Petřín\n- [ ] Un concierto pequeño\n'
	};
	for (const [name, text] of Object.entries(FILES)) {
		const f = join(config.filesDir, name);
		mkdirSync(dirname(f), { recursive: true });
		writeFileSync(f, text);
	}

	// Diario de ejemplo
	const LINES = ['Mañana en la librería y tarde de biblioteca. Cansa, pero bien.', 'Comida larga en casa y paseo. Nada más, y nada menos.', 'Semana larga. He leído un rato y a dormir.', 'Mucha gente en la tienda. Lo mejor, la cena.', '', 'Primer día de frío de verdad.', 'He avanzado con el huerto más de lo que esperaba.'];
	for (let i = 1; i <= 150; i++) {
		if ((i * 37) % 11 === 3) continue;
		const text = i === 3 ? 'Mi primera carrera de 10 km. Había músicos en la salida y Lucía esperando en la meta con un bocadillo. Quiero acordarme de este día cuando no me apetezca salir.' : LINES[i % LINES.length];
		saveEntry(addDays(today, -i), { text: text || (i % 2 ? 'Tranquilo.' : ''), score: text === LINES[2] ? null : i === 3 ? 10 : 4 + ((i * 13) % 6) });
	}

	// Una conversación en el historial
	db.prepare('INSERT OR IGNORE INTO chats (id, mode, title, messages, created_at, updated_at) VALUES (?,?,?,?,?,?)').run(
		'demo0000000000000001',
		'dash',
		'¿Cómo voy con el huerto?',
		JSON.stringify([
			{ role: 'user', content: '¿Cómo voy con el huerto?' },
			{ role: 'assistant', content: 'Llevas **2 de 6 pasos** y quedan 18 días. El siguiente es elegir las plantas: con las jardineras ya en casa, es cosa de una tarde. Si las compras esta semana, el riego te entra con margen.' }
		]),
		now - 2 * DAY,
		now - 2 * DAY
	);

	// El resumen de hoy y el último repaso semanal, ya escritos
	db.prepare('INSERT OR REPLACE INTO summaries (date, text, created_at) VALUES (?,?,?)').run(
		today,
		'Renueva hoy el abono de transporte\n\nHoy tienes la peluquería **a las 17:00**, en la calle Alfonso I. Lo primero sería renovar el abono, que caduca hoy, y devolver los libros de la biblioteca, que vencían ayer. Si sacas un rato, puedes hacer un examen de otros años de Estadística: es **dentro de 9 días** y te quedan 3 de los 4 pasos. También tienes 4 correos importantes sin leer.',
		now
	);
	// Un token que se vea que es de mentira
	db.prepare("UPDATE habits SET webhook_token = 'ejemplo-' || id WHERE webhook_token IS NOT NULL").run();
	setSetting('demo.seeded', '1');
}
