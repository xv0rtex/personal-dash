// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { config } from './config';

mkdirSync(config.dataDir, { recursive: true });

export const db = new Database(join(config.dataDir, 'vida.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// Migraciones en orden. Nunca edites una ya aplicada: añade otra al final.
const migrations: string[] = [
	`
	CREATE TABLE credentials (
		id TEXT PRIMARY KEY,
		public_key BLOB NOT NULL,
		counter INTEGER NOT NULL DEFAULT 0,
		transports TEXT,
		name TEXT NOT NULL,
		created_at INTEGER NOT NULL,
		last_used_at INTEGER
	);
	CREATE TABLE sessions (
		id TEXT PRIMARY KEY,
		credential_id TEXT REFERENCES credentials(id) ON DELETE CASCADE,
		created_at INTEGER NOT NULL,
		expires_at INTEGER NOT NULL,
		user_agent TEXT
	);
	CREATE TABLE challenges (
		id TEXT PRIMARY KEY,
		challenge TEXT NOT NULL,
		kind TEXT NOT NULL,
		expires_at INTEGER NOT NULL
	);
	CREATE TABLE settings (
		key TEXT PRIMARY KEY,
		value TEXT NOT NULL
	);
	CREATE TABLE habits (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		name TEXT NOT NULL,
		kind TEXT NOT NULL DEFAULT 'bool',
		goal REAL,
		unit TEXT,
		days TEXT NOT NULL DEFAULT '1111111',
		reminder_time TEXT,
		source TEXT NOT NULL DEFAULT 'manual',
		source_ref TEXT,
		webhook_token TEXT,
		position INTEGER NOT NULL DEFAULT 0,
		archived_at INTEGER,
		created_at INTEGER NOT NULL
	);
	CREATE TABLE habit_logs (
		habit_id INTEGER NOT NULL REFERENCES habits(id) ON DELETE CASCADE,
		date TEXT NOT NULL,
		value REAL NOT NULL DEFAULT 1,
		PRIMARY KEY (habit_id, date)
	);
	CREATE TABLE schedule_legs (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		weekday INTEGER NOT NULL,
		position INTEGER NOT NULL DEFAULT 0,
		from_label TEXT NOT NULL,
		from_address TEXT NOT NULL,
		to_label TEXT NOT NULL,
		to_address TEXT NOT NULL,
		arrive_time TEXT NOT NULL,
		mode TEXT NOT NULL DEFAULT 'transit',
		est_minutes INTEGER NOT NULL DEFAULT 45
	);
	CREATE TABLE schedule_exceptions (
		date TEXT PRIMARY KEY,
		note TEXT
	);
	CREATE TABLE feeds (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		name TEXT NOT NULL,
		url TEXT NOT NULL,
		category TEXT NOT NULL,
		enabled INTEGER NOT NULL DEFAULT 1
	);
	CREATE TABLE countdowns (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		label TEXT NOT NULL,
		date TEXT NOT NULL
	);
	CREATE TABLE summaries (
		date TEXT PRIMARY KEY,
		text TEXT NOT NULL,
		created_at INTEGER NOT NULL
	);
	CREATE TABLE actions (
		id TEXT PRIMARY KEY,
		tool TEXT NOT NULL,
		input TEXT NOT NULL,
		status TEXT NOT NULL,
		summary TEXT NOT NULL,
		undo TEXT,
		result TEXT,
		created_at INTEGER NOT NULL
	);
	CREATE TABLE notifications_sent (
		key TEXT PRIMARY KEY,
		sent_at INTEGER NOT NULL
	);
	`,
	`
	CREATE TABLE projects (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		title TEXT NOT NULL,
		notes TEXT,
		next_step TEXT,
		status TEXT NOT NULL DEFAULT 'idea',
		size TEXT,
		tags TEXT,
		link TEXT,
		position REAL NOT NULL DEFAULT 0,
		created_at INTEGER NOT NULL,
		updated_at INTEGER NOT NULL,
		started_at INTEGER,
		done_at INTEGER
	);
	CREATE INDEX projects_status ON projects (status, position);
	-- Referencias cortas para los botones de los avisos (Telegram admite 64 bytes)
	CREATE TABLE notify_refs (
		id TEXT PRIMARY KEY,
		data TEXT NOT NULL,
		created_at INTEGER NOT NULL
	);
	`,
	`
	-- Memoria del asistente: lo que el usuario le pide recordar
	CREATE TABLE notes (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		text TEXT NOT NULL,
		created_at INTEGER NOT NULL
	);
	-- Llamadas de voz: la conversación y un resumen para la siguiente
	CREATE TABLE call_logs (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		via TEXT NOT NULL,
		started_at INTEGER NOT NULL,
		ended_at INTEGER NOT NULL,
		transcript TEXT NOT NULL,
		summary TEXT
	);
	`,
	`
	-- Llamadas que te hace Claude por teléfono (programadas o al momento)
	CREATE TABLE scheduled_calls (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		at INTEGER NOT NULL,
		reason TEXT NOT NULL,
		kind TEXT NOT NULL DEFAULT 'manual',
		status TEXT NOT NULL DEFAULT 'pending',
		result TEXT,
		created_at INTEGER NOT NULL
	);
	CREATE INDEX scheduled_calls_due ON scheduled_calls (status, at);
	`,
	`
	-- Dentro de cada proyecto: pasos (con check) y diario de avances
	CREATE TABLE project_items (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		project_id INTEGER NOT NULL,
		kind TEXT NOT NULL,
		text TEXT NOT NULL,
		done INTEGER NOT NULL DEFAULT 0,
		position REAL NOT NULL DEFAULT 0,
		created_at INTEGER NOT NULL,
		done_at INTEGER
	);
	CREATE INDEX project_items_project ON project_items (project_id, kind, position);
	`,
	`
	-- Proyectos personales o de la uni, con fecha de entrega (del proyecto o de cada paso)
	ALTER TABLE projects ADD COLUMN area TEXT NOT NULL DEFAULT 'personal';
	ALTER TABLE projects ADD COLUMN due_date TEXT;
	ALTER TABLE project_items ADD COLUMN due TEXT;
	-- Avisos dentro de un proyecto («el lunes avísame de seguir con el TFG»)
	CREATE TABLE project_reminders (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		project_id INTEGER NOT NULL,
		at INTEGER NOT NULL,
		text TEXT NOT NULL,
		call INTEGER NOT NULL DEFAULT 0,
		status TEXT NOT NULL DEFAULT 'pending',
		created_at INTEGER NOT NULL,
		sent_at INTEGER
	);
	CREATE INDEX project_reminders_due ON project_reminders (status, at);
	`,
	`
	-- Consumo: Claude (tokens), transcripción, voz y teléfono, para Ajustes › Consumo
	CREATE TABLE usage_events (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		at INTEGER NOT NULL,
		source TEXT NOT NULL,
		service TEXT NOT NULL,
		model TEXT,
		input_tokens INTEGER NOT NULL DEFAULT 0,
		output_tokens INTEGER NOT NULL DEFAULT 0,
		cache_read INTEGER NOT NULL DEFAULT 0,
		cache_write INTEGER NOT NULL DEFAULT 0,
		units REAL,
		cost_usd REAL,
		subscription INTEGER NOT NULL DEFAULT 0,
		ref TEXT
	);
	CREATE INDEX usage_events_at ON usage_events (at);
	`,
	`
	-- Tokens para apps propias (p. ej. una del Mac): se guarda solo el hash
	CREATE TABLE api_tokens (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		name TEXT NOT NULL,
		prefix TEXT NOT NULL,
		hash TEXT NOT NULL UNIQUE,
		scopes TEXT NOT NULL,
		created_at INTEGER NOT NULL,
		last_used_at INTEGER,
		last_ip TEXT,
		revoked_at INTEGER
	);
	`,
	`
	-- Proyecto creado desde un evento del calendario de la uni (cal:<id del evento>)
	ALTER TABLE projects ADD COLUMN source_ref TEXT;
	CREATE INDEX projects_source_ref ON projects (source_ref);
	`,
	`
	-- Llamadas que Claude hace en tu nombre (reservar, preguntar algo…) y lo que salió
	CREATE TABLE agent_calls (
		id TEXT PRIMARY KEY,
		to_number TEXT NOT NULL,
		name TEXT,
		goal TEXT NOT NULL,
		info TEXT,
		after TEXT,
		status TEXT NOT NULL DEFAULT 'calling',
		why TEXT,
		transcript TEXT,
		result TEXT,
		created_at INTEGER NOT NULL,
		ended_at INTEGER
	);
	`,
	// Servicios desplegados: URLs que se comprueban cada minuto
	`
	CREATE TABLE monitored_services (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		name TEXT NOT NULL,
		url TEXT NOT NULL,
		notify_telegram INTEGER NOT NULL DEFAULT 1,
		call_phone INTEGER NOT NULL DEFAULT 0,
		status TEXT NOT NULL DEFAULT 'unknown',
		fails INTEGER NOT NULL DEFAULT 0,
		last_checked_at INTEGER,
		last_change_at INTEGER,
		last_ms INTEGER,
		last_code INTEGER,
		last_error TEXT,
		last_alert_at INTEGER,
		alerted INTEGER NOT NULL DEFAULT 0,
		sort INTEGER NOT NULL DEFAULT 0,
		created_at INTEGER NOT NULL
	);
	CREATE TABLE service_checks (
		service_id INTEGER NOT NULL REFERENCES monitored_services(id) ON DELETE CASCADE,
		at INTEGER NOT NULL,
		ok INTEGER NOT NULL,
		ms INTEGER
	);
	CREATE INDEX service_checks_by_service ON service_checks (service_id, at);
	`,
	// Apunte del diario que se creó al marcar un paso como hecho (para quitarlo si lo desmarcas)
	`
	ALTER TABLE project_items ADD COLUMN from_step INTEGER;
	`,
	// Taller: ideas que Claude desarrolla solo, paso a paso (cada una con su proyecto)
	`
	CREATE TABLE ideas (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		project_id INTEGER,
		title TEXT NOT NULL,
		model TEXT NOT NULL DEFAULT 'sonnet',
		notify TEXT NOT NULL DEFAULT 'telegram',
		status TEXT NOT NULL DEFAULT 'queued',
		session_id TEXT,
		summary TEXT,
		question TEXT,
		files TEXT,
		main_files TEXT,
		error TEXT,
		created_at INTEGER NOT NULL,
		updated_at INTEGER NOT NULL
	);
	CREATE TABLE idea_steps (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		idea_id INTEGER NOT NULL REFERENCES ideas(id) ON DELETE CASCADE,
		prompt TEXT NOT NULL,
		model TEXT NOT NULL,
		status TEXT NOT NULL DEFAULT 'queued',
		summary TEXT,
		question TEXT,
		changed TEXT,
		error TEXT,
		started_at INTEGER NOT NULL,
		ended_at INTEGER
	);
	CREATE INDEX idea_steps_by_idea ON idea_steps (idea_id, id);
	`,
	`
	-- Archivos que le mandas al bot de Telegram (para pasárselos al taller)
	CREATE TABLE tg_files (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		name TEXT NOT NULL,
		mime TEXT,
		size INTEGER NOT NULL,
		path TEXT NOT NULL,
		caption TEXT,
		idea_id INTEGER,
		created_at INTEGER NOT NULL
	);
	`,
	`
	-- Avisos de un paso concreto del proyecto (si no, son del proyecto en general)
	ALTER TABLE project_reminders ADD COLUMN item_id INTEGER;
	`,
	`
	-- Fechas de los proyectos copiadas a Google Calendar: qué evento es de qué entrega o paso
	CREATE TABLE project_cal_events (
		key TEXT PRIMARY KEY,
		calendar_id TEXT NOT NULL,
		event_id TEXT NOT NULL,
		hash TEXT NOT NULL
	);
	`,
	`
	-- Lo que tarda cada traslado según Google en SU día y hora (con el tráfico previsto),
	-- para no calcularlo con el tráfico del momento en que lo miras
	CREATE TABLE route_estimates (
		key TEXT PRIMARY KEY,
		date TEXT NOT NULL,
		minutes INTEGER NOT NULL,
		fetched_at INTEGER NOT NULL
	);
	`,
	`
	-- Historial del chat de Claude (con tu dashboard y limpio): cada conversación entera
	CREATE TABLE chats (
		id TEXT PRIMARY KEY,
		mode TEXT NOT NULL,
		title TEXT NOT NULL,
		messages TEXT NOT NULL,
		created_at INTEGER NOT NULL,
		updated_at INTEGER NOT NULL
	);
	CREATE INDEX chats_updated ON chats(updated_at);
	`,
	`
	-- Carpeta de cada idea del taller («12 - Web cafetería»), que se sincroniza con tu Mac
	ALTER TABLE ideas ADD COLUMN folder TEXT;
	`,
	`
	-- Passkeys normales o llaves de seguridad U2F (el Flipper Zero, llaves antiguas): estas no
	-- guardan la credencial ni piden PIN, y entran con su propio botón
	ALTER TABLE credentials ADD COLUMN kind TEXT NOT NULL DEFAULT 'passkey';
	`,
	`
	-- Cuentas de correo (bandeja unificada). La contraseña va cifrada con ENCRYPTION_KEY
	-- (AES-256-GCM): sin el .env no se puede leer. Los correos no se guardan: se leen del servidor.
	CREATE TABLE mail_accounts (
		id INTEGER PRIMARY KEY,
		name TEXT NOT NULL,
		email TEXT NOT NULL,
		kind TEXT NOT NULL,
		host TEXT NOT NULL,
		port INTEGER NOT NULL,
		security TEXT NOT NULL,
		username TEXT NOT NULL,
		secret TEXT NOT NULL,
		color TEXT NOT NULL,
		position INTEGER NOT NULL DEFAULT 0,
		created_at INTEGER NOT NULL,
		last_ok INTEGER,
		last_error TEXT
	);
	`,
	`
	-- Clasificación del correo: si es importante, de qué tipo y por qué (el motivo y lo que hay que
	-- hacer van cifrados: resumen el contenido). mid = huella del Message-ID, no el Message-ID.
	CREATE TABLE mail_labels (
		account INTEGER NOT NULL,
		mid TEXT NOT NULL,
		important INTEGER NOT NULL,
		category TEXT NOT NULL,
		note TEXT,
		source TEXT NOT NULL,
		created_at INTEGER NOT NULL,
		PRIMARY KEY (account, mid)
	);
	CREATE INDEX mail_labels_created ON mail_labels(created_at);
	-- Remitentes o dominios que siempre son (o nunca son) importantes
	CREATE TABLE mail_rules (
		id INTEGER PRIMARY KEY,
		pattern TEXT NOT NULL UNIQUE,
		important INTEGER NOT NULL,
		created_at INTEGER NOT NULL
	);
	`,
	`
	-- El análisis del correo se apuntaba en «Otros» (Haiku, sin referencia) hasta que tuvo su
	-- apartado en Consumo: se pasa a «Correo». Antes del correo no había nada así en «Otros».
	UPDATE usage_events SET source = 'correo'
	WHERE source = 'otros' AND ref IS NULL AND lower(model) LIKE '%haiku%' AND at >= 1793746800000
		AND EXISTS (SELECT 1 FROM mail_accounts);
	`,
	`
	-- Memoria por temas: de dónde sale cada nota (a mano, el asistente o la revisión automática)
	-- y cuándo se cambió; y el registro de lo que va aprendiendo (para verlo y deshacerlo)
	ALTER TABLE notes ADD COLUMN topic TEXT NOT NULL DEFAULT 'otros';
	ALTER TABLE notes ADD COLUMN source TEXT NOT NULL DEFAULT 'chat';
	ALTER TABLE notes ADD COLUMN updated_at INTEGER;
	CREATE TABLE memory_log (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		at INTEGER NOT NULL,
		op TEXT NOT NULL,
		note_id INTEGER,
		before TEXT,
		after TEXT,
		source TEXT NOT NULL,
		why TEXT,
		undone INTEGER NOT NULL DEFAULT 0
	);
	CREATE INDEX memory_log_at ON memory_log(at);
	`,
	// Despertador: «altavoz» si lo pusiste en casa (con la etiqueta NFC); si no, llamada
	`ALTER TABLE scheduled_calls ADD COLUMN via TEXT`,
	// Correo: prioridad (urgente, importante, normal, sin interés) además de importante sí/no
	`ALTER TABLE mail_labels ADD COLUMN priority TEXT`,
	// Repaso semanal (los domingos): el texto de Claude y los datos con los que lo escribió
	`CREATE TABLE weekly_reviews (
		week TEXT PRIMARY KEY,
		text TEXT NOT NULL,
		data TEXT NOT NULL,
		created_at INTEGER NOT NULL
	)`,
	// Seguimiento de pendientes en las llamadas: lo que dijiste, hasta cuándo no insistir y cuándo se te recordó
	`ALTER TABLE projects ADD COLUMN follow_note TEXT;
	ALTER TABLE projects ADD COLUMN follow_until TEXT;
	ALTER TABLE projects ADD COLUMN follow_said_at INTEGER;
	ALTER TABLE projects ADD COLUMN follow_at INTEGER;
	ALTER TABLE projects ADD COLUMN follow_count INTEGER NOT NULL DEFAULT 0;
	ALTER TABLE projects ADD COLUMN follow_note_id INTEGER`,
	// Taller: lo que fue haciendo en cada paso. Y se arregla un cruce: la sesión de Claude y la carpeta
	// se guardaban cambiadas (por eso cada paso empezaba una sesión nueva en vez de seguir la suya)
	`ALTER TABLE idea_steps ADD COLUMN progress TEXT;
	UPDATE ideas SET session_id = folder, folder = session_id
		WHERE folder GLOB '????????-????-????-????-????????????' AND (session_id IS NULL OR session_id NOT GLOB '????????-????-????-????-????????????')`,
	// La bienvenida solo sale en instalaciones nuevas: si ya había alguien registrado, se da por hecha
	`INSERT OR IGNORE INTO settings (key, value) SELECT 'setup.done', '1' WHERE EXISTS (SELECT 1 FROM credentials)`,
	// Proyectos por fases: el modo del proyecto, las fases (como elementos «phase») y la fase de cada paso
	`ALTER TABLE projects ADD COLUMN mode TEXT NOT NULL DEFAULT 'simple';
	ALTER TABLE project_items ADD COLUMN phase_id INTEGER`,
	// Regalos: personas (con su cumpleaños) e ideas de regalo con enlace, precio y en qué punto están
	`CREATE TABLE gift_people (
		id INTEGER PRIMARY KEY,
		name TEXT NOT NULL,
		notes TEXT,
		birthday TEXT,
		created_at INTEGER NOT NULL
	);
	CREATE TABLE gifts (
		id INTEGER PRIMARY KEY,
		person_id INTEGER REFERENCES gift_people(id) ON DELETE SET NULL,
		title TEXT NOT NULL,
		link TEXT,
		image TEXT,
		price REAL,
		notes TEXT,
		occasion TEXT,
		status TEXT NOT NULL DEFAULT 'idea',
		created_at INTEGER NOT NULL,
		updated_at INTEGER NOT NULL
	);
	CREATE INDEX gifts_person ON gifts(person_id)`,
	// Regalos: fechas que apuntas tú (un santo, un aniversario, algo especial), cada año o una sola vez
	`CREATE TABLE gift_events (
		id INTEGER PRIMARY KEY,
		name TEXT NOT NULL,
		date TEXT NOT NULL,
		person_id INTEGER REFERENCES gift_people(id) ON DELETE SET NULL,
		created_at INTEGER NOT NULL
	)`,
	// Notificaciones de la app (Web Push): un dispositivo por fila
	`CREATE TABLE push_subs (
		id INTEGER PRIMARY KEY,
		endpoint TEXT NOT NULL UNIQUE,
		p256dh TEXT NOT NULL,
		auth TEXT NOT NULL,
		label TEXT NOT NULL,
		created_at INTEGER NOT NULL,
		last_ok INTEGER
	)`,
	// Registro de avisos: se guardan antes de mandarlos, para reintentar los que fallen y ver el historial
	`CREATE TABLE notices (
		id INTEGER PRIMARY KEY,
		title TEXT NOT NULL,
		body TEXT NOT NULL,
		path TEXT,
		status TEXT NOT NULL,
		payload TEXT,
		sent_by TEXT,
		error TEXT,
		attempts INTEGER NOT NULL DEFAULT 0,
		third INTEGER NOT NULL DEFAULT 0,
		tg_message INTEGER,
		created_at INTEGER NOT NULL,
		next_at INTEGER,
		expires_at INTEGER NOT NULL,
		sent_at INTEGER
	);
	CREATE INDEX notices_next ON notices(status, next_at)`,
	// Iniciativa de TARS: lo que te ha propuesto y lo que contestaste (con eso aprende de qué hablarte)
	`CREATE TABLE nudges (
		id INTEGER PRIMARY KEY,
		kind TEXT NOT NULL,
		key TEXT NOT NULL,
		title TEXT NOT NULL,
		body TEXT NOT NULL,
		data TEXT NOT NULL,
		answer TEXT NOT NULL DEFAULT '',
		created_at INTEGER NOT NULL,
		answered_at INTEGER,
		snooze_until INTEGER,
		snoozed INTEGER NOT NULL DEFAULT 0
	);
	CREATE INDEX nudges_at ON nudges(created_at)`,
	// Discos del servidor: lecturas de temperatura (30 días) y el resumen de cada día (siempre)
	`CREATE TABLE disk_temps (
		disk TEXT NOT NULL,
		at INTEGER NOT NULL,
		temp REAL NOT NULL,
		PRIMARY KEY (disk, at)
	) WITHOUT ROWID;
	CREATE TABLE disk_days (
		disk TEXT NOT NULL,
		date TEXT NOT NULL,
		at INTEGER NOT NULL,
		tmin REAL,
		tmax REAL,
		tsum REAL NOT NULL DEFAULT 0,
		n INTEGER NOT NULL DEFAULT 0,
		used INTEGER,
		w0 INTEGER,
		written INTEGER,
		PRIMARY KEY (disk, date)
	) WITHOUT ROWID`,
	// Quién escribe en cada disco (bytes al día; la fuente '*' es el disco entero) y espacio ocupado, cada hora
	`CREATE TABLE io_last (
		disk TEXT NOT NULL,
		source TEXT NOT NULL,
		raw INTEGER NOT NULL,
		at INTEGER NOT NULL,
		since INTEGER NOT NULL,
		PRIMARY KEY (disk, source)
	) WITHOUT ROWID;
	CREATE TABLE io_days (
		disk TEXT NOT NULL,
		source TEXT NOT NULL,
		date TEXT NOT NULL,
		bytes INTEGER NOT NULL DEFAULT 0,
		PRIMARY KEY (disk, source, date)
	) WITHOUT ROWID;
	CREATE TABLE space_hist (
		name TEXT NOT NULL,
		at INTEGER NOT NULL,
		used INTEGER NOT NULL,
		total INTEGER NOT NULL,
		PRIMARY KEY (name, at)
	) WITHOUT ROWID`,
	// Bandeja de avisos: tipo, grupo (lo repetido sale una vez), leído, pospuesto y qué hiciste con él.
	// Lo de antes de la bandeja entra como leído
	`ALTER TABLE notices ADD COLUMN kind TEXT NOT NULL DEFAULT 'otro';
	ALTER TABLE notices ADD COLUMN grp TEXT;
	ALTER TABLE notices ADD COLUMN ref TEXT;
	ALTER TABLE notices ADD COLUMN read_at INTEGER;
	ALTER TABLE notices ADD COLUMN snoozed INTEGER NOT NULL DEFAULT 0;
	ALTER TABLE notices ADD COLUMN result TEXT;
	UPDATE notices SET read_at = created_at;
	CREATE INDEX notices_unread ON notices(read_at, grp)`,
	// Freno al scroll: cada vez que abres Instagram (u otra app), qué se te propuso y si entraste
	`CREATE TABLE app_opens (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		app TEXT NOT NULL,
		at INTEGER NOT NULL,
		idea TEXT,
		answer TEXT NOT NULL DEFAULT '',
		answered_at INTEGER
	);
	CREATE INDEX app_opens_app ON app_opens(app, at)`,
	// Hábitos con meta semanal (veces por semana), versión mínima que también cuenta y sesiones que
	// TARS reserva en el calendario. Cada fila es una sesión; al pasarla de día, la nueva apunta a la vieja
	`ALTER TABLE habits ADD COLUMN weekly INTEGER;
	ALTER TABLE habits ADD COLUMN min_goal REAL;
	ALTER TABLE habits ADD COLUMN plan INTEGER NOT NULL DEFAULT 0;
	ALTER TABLE habits ADD COLUMN session_min INTEGER NOT NULL DEFAULT 60;
	ALTER TABLE habits ADD COLUMN slot_from TEXT NOT NULL DEFAULT '08:00';
	ALTER TABLE habits ADD COLUMN slot_to TEXT NOT NULL DEFAULT '21:30';
	CREATE TABLE habit_slots (
		id INTEGER PRIMARY KEY,
		habit_id INTEGER NOT NULL REFERENCES habits(id) ON DELETE CASCADE,
		date TEXT NOT NULL,
		start TEXT NOT NULL,
		end TEXT NOT NULL,
		calendar_id TEXT NOT NULL,
		event_id TEXT NOT NULL,
		status TEXT NOT NULL DEFAULT 'booked',
		moved_from INTEGER,
		created_at INTEGER NOT NULL
	);
	CREATE INDEX habit_slots_week ON habit_slots(habit_id, date)`,
	// Sesiones antes de trabajar (tus horas, en el ajuste habits.mornings). En days, un 2 es un día opcional
	`ALTER TABLE habits ADD COLUMN early INTEGER NOT NULL DEFAULT 0`,
	// Entreno: lo que has corrido (una carrera por día) y los entrenos de fuerza que manda openGym
	`CREATE TABLE runs (
		date TEXT PRIMARY KEY,
		km REAL,
		minutes REAL,
		feel TEXT,
		source TEXT NOT NULL DEFAULT 'manual',
		created_at INTEGER NOT NULL
	);
	CREATE TABLE workouts (
		id TEXT PRIMARY KEY,
		date TEXT NOT NULL,
		name TEXT NOT NULL,
		minutes REAL,
		exercises TEXT NOT NULL,
		records TEXT NOT NULL DEFAULT '[]',
		unit TEXT NOT NULL DEFAULT 'kg',
		created_at INTEGER NOT NULL
	);
	CREATE INDEX workouts_date ON workouts(date)`,
	// Recordatorios propios (antes, listas To-do de Home Assistant). En una instalación que ya existía queda
	// pendiente traer los que había; en una nueva no hay nada que traer
	`CREATE TABLE reminder_lists (
		id TEXT PRIMARY KEY,
		name TEXT NOT NULL,
		position INTEGER NOT NULL DEFAULT 0,
		created_at INTEGER NOT NULL,
		imported_at INTEGER
	);
	CREATE TABLE reminders (
		id INTEGER PRIMARY KEY,
		list_id TEXT NOT NULL REFERENCES reminder_lists(id) ON DELETE CASCADE,
		uid TEXT NOT NULL,
		summary TEXT NOT NULL,
		due TEXT,
		description TEXT,
		created_at INTEGER NOT NULL,
		done_at INTEGER,
		UNIQUE (list_id, uid)
	);
	INSERT OR IGNORE INTO settings (key, value) SELECT 'reminders.import', 'pending' WHERE EXISTS (SELECT 1 FROM credentials)`,
	// De qué has hablado con TARS y los temas que se le quedan para retomar otro día
	`CREATE TABLE talks (
		id INTEGER PRIMARY KEY,
		key TEXT NOT NULL,
		source TEXT NOT NULL,
		at INTEGER NOT NULL,
		summary TEXT NOT NULL,
		private INTEGER NOT NULL DEFAULT 0
	);
	CREATE INDEX talks_at ON talks(at);
	CREATE TABLE talk_threads (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		kind TEXT NOT NULL,
		topic TEXT NOT NULL,
		question TEXT NOT NULL,
		from_date TEXT NOT NULL,
		until_date TEXT NOT NULL,
		private INTEGER NOT NULL DEFAULT 0,
		status TEXT NOT NULL,
		asked INTEGER NOT NULL DEFAULT 0,
		asked_at INTEGER,
		created_at INTEGER NOT NULL
	);
	CREATE INDEX talk_threads_open ON talk_threads(status, from_date)`,
	// Foco: en qué te has centrado y cuánto. subject: p:<proyecto>, h:<hábito> o t:<texto>
	`CREATE TABLE focus_sessions (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		label TEXT NOT NULL,
		subject TEXT NOT NULL,
		planned INTEGER NOT NULL,
		started_at INTEGER NOT NULL,
		ends_at INTEGER NOT NULL,
		ended_at INTEGER,
		minutes INTEGER NOT NULL DEFAULT 0
	);
	CREATE INDEX focus_sessions_start ON focus_sessions(started_at);
	CREATE UNIQUE INDEX focus_sessions_one ON focus_sessions((ended_at IS NULL)) WHERE ended_at IS NULL`,
	// Minutos de uso de cada app en el iPhone, por día (los manda el Mac)
	`CREATE TABLE app_use (
		app TEXT NOT NULL,
		date TEXT NOT NULL,
		seconds INTEGER NOT NULL,
		PRIMARY KEY (app, date)
	) WITHOUT ROWID`,
	// el usuario prefiere no llevar los minutos: fuera la tabla y sus ajustes
	`DROP TABLE app_use;
	DELETE FROM settings WHERE key IN ('freno.limit', 'freno.until')`,
	// Sueño calculado con el atajo de la llamada, porque no llegó el del reloj
	`ALTER TABLE habit_logs ADD COLUMN estimated INTEGER NOT NULL DEFAULT 0`,
	// Objetivos: libros y pelis, experiencias y el diario. Las fotos van aquí para que entren en la
	// copia de seguridad; lo del diario (texto, nota y fotos), siempre cifrado con ENCRYPTION_KEY.
	`CREATE TABLE media (
		id INTEGER PRIMARY KEY,
		kind TEXT NOT NULL,
		title TEXT NOT NULL,
		author TEXT,
		pages INTEGER,
		page INTEGER NOT NULL DEFAULT 0,
		minutes INTEGER,
		status TEXT NOT NULL DEFAULT 'pending',
		rating INTEGER,
		finished_on TEXT,
		created_at INTEGER NOT NULL,
		updated_at INTEGER NOT NULL
	);
	CREATE TABLE experiences (
		id INTEGER PRIMARY KEY,
		title TEXT NOT NULL,
		note TEXT,
		kind TEXT,
		date TEXT,
		end_date TEXT,
		done_on TEXT,
		calendar_id TEXT,
		event_id TEXT,
		created_at INTEGER NOT NULL
	);
	CREATE TABLE experience_photos (
		experience_id INTEGER PRIMARY KEY REFERENCES experiences(id) ON DELETE CASCADE,
		type TEXT NOT NULL,
		data BLOB NOT NULL,
		created_at INTEGER NOT NULL
	);
	CREATE TABLE diary (
		date TEXT PRIMARY KEY,
		body TEXT NOT NULL,
		updated_at INTEGER NOT NULL
	);
	CREATE TABLE diary_photos (
		id TEXT PRIMARY KEY,
		date TEXT NOT NULL,
		data TEXT NOT NULL,
		created_at INTEGER NOT NULL
	);
	CREATE INDEX diary_photos_date ON diary_photos (date)`,
	// Entreno a la par con openGym: los entrenos y carreras ya vistos (se marcan una vez), los nombres en
	// español y el músculo de cada ejercicio
	`CREATE TABLE gym_seen (id TEXT PRIMARY KEY);
	INSERT INTO gym_seen (id) SELECT id FROM workouts;
	CREATE TABLE gym_exercises (
		id TEXT PRIMARY KEY,
		name TEXT,
		part TEXT,
		target TEXT
	)`,
	// Carátula de cada peli: el archivo en TMDB. NULL: sin buscar todavía; '': no la hay
	`ALTER TABLE media ADD COLUMN poster TEXT`,
	// Las portadas que pones tú con una foto. En media.poster queda «foto:<id>:<cuándo>»
	`CREATE TABLE media_covers (
		media_id INTEGER PRIMARY KEY REFERENCES media(id) ON DELETE CASCADE,
		type TEXT NOT NULL,
		data BLOB NOT NULL
	)`,
	// 1: ya se han buscado sus páginas. Si las borras, no vuelven solas
	`ALTER TABLE media ADD COLUMN pages_looked INTEGER NOT NULL DEFAULT 0`
];

db.exec('CREATE TABLE IF NOT EXISTS _migrations (n INTEGER PRIMARY KEY)');
const applied = new Set(
	(db.prepare('SELECT n FROM _migrations').all() as { n: number }[]).map((r) => r.n)
);
for (const [i, sql] of migrations.entries()) {
	if (applied.has(i)) continue;
	db.transaction(() => {
		db.exec(sql);
		db.prepare('INSERT INTO _migrations (n) VALUES (?)').run(i);
		if (i === 0) seed();
	})();
}

function seed() {
	const now = Date.now();
	const h = db.prepare(
		'INSERT INTO habits (name, kind, goal, unit, days, reminder_time, position, created_at) VALUES (?,?,?,?,?,?,?,?)'
	);
	h.run('Deporte', 'bool', null, null, '1111100', null, 0, now);
	h.run('Agua', 'count', 8, 'vasos', '1111111', null, 1, now);
	h.run('Lectura', 'count', 10, 'páginas', '1111111', null, 2, now);
	h.run('Sueño', 'time', 480, 'min', '1111111', null, 3, now);

	// weekday: 0 = lunes … 6 = domingo
	const s = db.prepare(
		'INSERT INTO schedule_legs (weekday, position, from_label, from_address, to_label, to_address, arrive_time, mode, est_minutes) VALUES (?,?,?,?,?,?,?,?,?)'
	);
	const casa = ['Casa', 'Puerta del Sol, Madrid'];
	const curro = ['Trabajo', 'Paseo de la Castellana 100, Madrid'];
	const uni = ['Uni', 'Campus Norte, Madrid'];
	for (const day of [0, 1, 2, 3, 4]) s.run(day, 0, ...casa, ...curro, '09:00', 'transit', 30);
	s.run(2, 1, ...curro, ...uni, '16:00', 'transit', 25);

	const f = db.prepare('INSERT INTO feeds (name, url, category) VALUES (?,?,?)');
	f.run('El País', 'https://feeds.elpais.com/mrss-s/pages/ep/site/elpais.com/portada', 'actualidad');
	f.run('Cadena SER', 'https://cadenaser.com/arc/outboundfeeds/rss/?outputType=xml', 'actualidad');
	f.run('The Hacker News', 'https://feeds.feedburner.com/TheHackersNews', 'ciber');
	f.run('BleepingComputer', 'https://www.bleepingcomputer.com/feed/', 'ciber');
	f.run('Una al Día', 'https://unaaldia.hispasec.com/feed', 'ciber');

	const set = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)');
	set.run('schedule.margin', '10');
	set.run('schedule.notify', '1');
	set.run('schedule.notifyBefore', '15');
}

export function getSetting(key: string, fallback = ''): string {
	const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as
		| { value: string }
		| undefined;
	return row?.value ?? fallback;
}

export function setSetting(key: string, value: string) {
	db.prepare(
		'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
	).run(key, value);
}

export function deleteSetting(key: string) {
	db.prepare('DELETE FROM settings WHERE key = ?').run(key);
}
