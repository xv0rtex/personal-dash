// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Funciones del dashboard que se pueden encender y apagar (Ajustes › Funciones).
// Lo básico (Hoy, Calendario, el chat con Claude, Consumo) va siempre. Lo demás es opcional:
// apagado, desaparece de la barra, de Hoy, de Ajustes y de lo que puede hacer Claude.

export type FeatureId =
	| 'regalos'
	| 'cerebro'
	| 'recordatorios'
	| 'habitos'
	| 'freno'
	| 'foco'
	| 'proyectos'
	| 'uni'
	| 'trabajo'
	| 'horario'
	| 'correo'
	| 'gastos'
	| 'noticias'
	| 'casa'
	| 'homelab'
	| 'impresora'
	| 'altavoz'
	| 'archivos'
	| 'llamadas'
	| 'taller'
	| 'traslados'
	| 'memoria'
	| 'cuentas'
	| 'mac'
	| 'apps';

export type FeatureDef = {
	id: FeatureId;
	label: string;
	desc: string;
	group: 'Día a día' | 'Calendario' | 'Casa y servidores' | 'Claude' | 'Conexiones';
	/** Encendida de serie (modo «base»). Las que no, hay que encenderlas a mano. */
	base: boolean;
	/** Qué hay que configurar para que funcione (se comprueba en el servidor) */
	needs?: string;
	/** Solo tiene sentido si esta otra está encendida */
	parent?: FeatureId;
};

export const FEATURES: FeatureDef[] = [
	{ id: 'recordatorios', group: 'Día a día', base: true, label: 'Recordatorios', desc: 'Tus listas de cosas pendientes en Hoy, con avisos a su hora.' },
	{ id: 'habitos', group: 'Día a día', base: true, label: 'Objetivos', desc: 'Hábitos con rachas y tu progreso por semanas, libros y pelis, experiencias, un diario cifrado y la pestaña Entreno (fuerza y correr).' },
	{ id: 'freno', group: 'Día a día', base: false, label: 'Freno al scroll', desc: 'Al abrir Instagram, el iPhone te propone otra cosa antes de seguir y cuenta las veces que entras.', needs: 'Apps y tokens y un atajo en el iPhone' },
	{ id: 'foco', group: 'Día a día', base: true, label: 'Foco', desc: 'Un rato para una sola cosa, con la cuenta atrás en la pantalla bloqueada del iPhone y el tiempo apuntado.' },
	{ id: 'proyectos', group: 'Día a día', base: true, label: 'Proyectos', desc: 'Ideas y proyectos con pasos, bitácora, fechas y avisos.' },
	{ id: 'uni', group: 'Día a día', base: false, parent: 'proyectos', label: 'Universidad', desc: 'Pestaña Uni en Proyectos, con entregas y exámenes (también desde un calendario) y avisos el día antes.' },
	{ id: 'trabajo', group: 'Día a día', base: false, parent: 'proyectos', label: 'Trabajo', desc: 'Pestaña del trabajo en Proyectos y un calendario del trabajo aparte: subes su .ics y solo se ve en la vista Horario.' },
	{ id: 'correo', group: 'Día a día', base: false, label: 'Correo', desc: 'Bandeja unificada (IMAP), clasificada por IA: urgente, importante, con fecha límite…', needs: 'una cuenta en Ajustes › Correo' },
	{ id: 'gastos', group: 'Día a día', base: false, label: 'Gastos', desc: 'Lo que llevas gastado este mes, por categorías, desde tu web de gastos.', needs: 'GASTOS_URL y GASTOS_TOKEN' },
	{ id: 'noticias', group: 'Día a día', base: true, label: 'Noticias', desc: 'Tus fuentes RSS y un resumen del día hecho por IA.' },
	{ id: 'regalos', group: 'Día a día', base: false, label: 'Regalos', desc: 'Una lista privada de ideas de regalo por persona, con enlaces, precios y las ocasiones que se acercan.' },
	{ id: 'cuentas', group: 'Día a día', base: true, label: 'Cuentas atrás', desc: 'Días que faltan para lo que esperas, en Hoy.' },
	{ id: 'archivos', group: 'Día a día', base: true, label: 'Archivos', desc: 'Una carpeta en el navegador: subir, ver, descargar y editar Markdown. Claude la usa por rutas.' },

	{ id: 'horario', group: 'Calendario', base: false, label: 'Vista Horario', desc: 'La semana por horas, como Outlook, además de la de tarjetas.' },
	{ id: 'traslados', group: 'Calendario', base: true, label: 'Traslados', desc: 'A qué hora salir según el tráfico, con aviso antes de irte.', needs: 'GOOGLE_MAPS_API_KEY' },

	{ id: 'casa', group: 'Casa y servidores', base: true, label: 'Casa', desc: 'Luces, enchufes y sensores de Home Assistant.', needs: 'Home Assistant' },
	{ id: 'homelab', group: 'Casa y servidores', base: false, label: 'Homelab', desc: 'Proxmox (nodos, máquinas, discos) y las webs que vigilas.', needs: 'Proxmox' },
	{ id: 'impresora', group: 'Casa y servidores', base: false, parent: 'casa', label: 'Impresora de tickets', desc: 'Imprime tu día, la compra o una nota en una impresora térmica (script de Home Assistant).', needs: 'Home Assistant' },
	{ id: 'altavoz', group: 'Casa y servidores', base: false, parent: 'casa', label: 'Altavoz de casa', desc: 'Avisos hablados y el despertador por un Echo (Alexa Media Player).', needs: 'Home Assistant' },

	{ id: 'memoria', group: 'Claude', base: true, label: 'Memoria', desc: 'Claude recuerda lo que le cuentas de ti entre conversaciones.' },
	{ id: 'llamadas', group: 'Claude', base: true, label: 'Llamadas', desc: 'Hablar con Claude por voz: desde la web, por teléfono y la llamada de buenos días.', needs: 'el servicio de voz (VOICE_URL)' },
	{ id: 'cerebro', group: 'Claude', base: false, label: 'Cerebro', desc: 'Tu segundo cerebro en Obsidian (RAW, Wiki y Output): la memoria común de tus IAs, sincronizada con tu Mac.', needs: 'CEREBRO_PATH y la carpeta del vault montada' },
	{ id: 'taller', group: 'Claude', base: true, label: 'Taller', desc: 'Claude Code en su propio contenedor: desarrolla tus ideas y trabaja con los archivos que le pasas.', needs: 'TALLER_URL y TALLER_SECRET' },

	{ id: 'mac', group: 'Conexiones', base: true, label: 'Tu Mac', desc: 'Una carpeta sincronizada con tu ordenador (Syncthing) y el botón «Al Mac».', needs: 'el perfil sync (Syncthing)' },
	{ id: 'apps', group: 'Conexiones', base: false, label: 'Apps y tokens', desc: 'API con tokens para tus propias apps, atajos del móvil o Home Assistant (/api/v1).' }
];

export const FEATURE_IDS = FEATURES.map((f) => f.id);
export type FeatureMap = Record<FeatureId, boolean>;

/** Qué función hace falta para cada herramienta de Claude (las que no salen aquí van siempre) */
export const TOOL_FEATURE: Record<string, FeatureId> = {
	list_todos: 'recordatorios',
	add_todo: 'recordatorios',
	update_todo: 'recordatorios',
	complete_todo: 'recordatorios',
	remove_todo: 'recordatorios',
	get_habits: 'habitos',
	get_media: 'habitos',
	add_media: 'habitos',
	update_media: 'habitos',
	get_experiences: 'habitos',
	add_experience: 'habitos',
	update_experience: 'habitos',
	get_training: 'habitos',
	log_run: 'habitos',
	training_plan: 'habitos',
	log_habit: 'habitos',
	get_trips: 'traslados',
	create_trip: 'traslados',
	when_to_leave: 'traslados',
	get_news: 'noticias',
	get_home: 'casa',
	toggle_home: 'casa',
	disk_power: 'homelab',
	say_at_home: 'altavoz',
	print_ticket: 'impresora',
	add_countdown: 'cuentas',
	get_countdowns: 'cuentas',
	get_gifts: 'regalos',
	add_gift: 'regalos',
	add_gift_date: 'regalos',
	update_gift: 'regalos',
	get_projects: 'proyectos',
	add_project: 'proyectos',
	update_project: 'proyectos',
	get_project: 'proyectos',
	log_project: 'proyectos',
	add_project_step: 'proyectos',
	add_project_phase: 'proyectos',
	update_project_phase: 'proyectos',
	update_project_step: 'proyectos',
	check_project_step: 'proyectos',
	add_project_reminder: 'proyectos',
	delete_project_reminder: 'proyectos',
	get_deadlines: 'proyectos',
	get_followups: 'proyectos',
	project_followup: 'proyectos',
	cerebro_apuntar: 'cerebro',
	cerebro_buscar: 'cerebro',
	cerebro_leer: 'cerebro',
	cerebro_consultar: 'cerebro',
	remember: 'memoria',
	update_note: 'memoria',
	recall: 'memoria',
	forget: 'memoria',
	get_expenses: 'gastos',
	get_emails: 'correo',
	read_email: 'correo',
	schedule_call: 'llamadas',
	call_and_say: 'llamadas',
	call_on_my_behalf: 'llamadas',
	get_agent_calls: 'llamadas',
	get_scheduled_calls: 'llamadas',
	cancel_call: 'llamadas',
	start_idea: 'taller',
	continue_idea: 'taller',
	send_idea_files: 'taller',
	add_idea_files: 'taller',
	cancel_idea: 'taller',
	get_ideas: 'taller',
	list_files: 'archivos',
	read_file: 'archivos',
	write_file: 'archivos',
	move_file: 'archivos',
	delete_file: 'archivos',
	send_file: 'archivos',
	send_to_mac: 'mac'
};

/** A qué función pertenece cada página y cada API (la primera que coincide) */
export const ROUTE_FEATURE: [RegExp, FeatureId][] = [
	[/^\/(cerebro|api\/cerebro)(\/|$)/, 'cerebro'],
	[/^\/(regalos|api\/gifts)(\/|$)/, 'regalos'],
	[/^\/(correo|ajustes\/correo|api\/mail)(\/|$)/, 'correo'],
	[/^\/(objetivos|api\/(ocio|experiencias|diario|viajes)|habitos|ajustes\/habitos|api\/habits|entreno|api\/running|api\/gym)(\/|$)/, 'habitos'],
	[/^\/(ajustes\/freno|api\/freno)(\/|$)/, 'freno'],
	[/^\/api\/focus(\/|$)/, 'foco'],
	[/^\/(proyectos|api\/projects)(\/|$)/, 'proyectos'],
	[/^\/(ajustes\/universidad|api\/uni)(\/|$)/, 'uni'],
	[/^\/(gastos)(\/|$)/, 'gastos'],
	[/^\/(noticias|ajustes\/noticias|api\/news|api\/feeds)(\/|$)/, 'noticias'],
	[/^\/api\/(printer)(\/|$)/, 'impresora'],
	[/^\/api\/(speaker)(\/|$)/, 'altavoz'],
	[/^\/(casa\/discos|api\/homelab|api\/services)(\/|$)/, 'homelab'],
	[/^\/api\/home(\/|$)/, 'casa'],
	[/^\/(archivos|api\/files)(\/|$)/, 'archivos'],
	[/^\/(ajustes\/llamadas|api\/calls|api\/voice)(\/|$)/, 'llamadas'],
	[/^\/api\/(taller)(\/|$)/, 'taller'],
	[/^\/(ajustes\/traslados|api\/trips)(\/|$)/, 'traslados'],
	[/^\/(ajustes\/memoria|api\/memory)(\/|$)/, 'memoria'],
	[/^\/(ajustes\/cuentas|api\/countdowns)(\/|$)/, 'cuentas'],
	[/^\/(ajustes\/mac|api\/sync)(\/|$)/, 'mac'],
	[/^\/(ajustes\/apps|api\/tokens|api\/v1)(\/|$)/, 'apps'],
	[/^\/api\/(todos)(\/|$)/, 'recordatorios'],
	[/^\/api\/(push)(\/|$)/, 'trabajo']
];

export const featureOfPath = (pathname: string): FeatureId | null => ROUTE_FEATURE.find(([re]) => re.test(pathname))?.[1] ?? null;
