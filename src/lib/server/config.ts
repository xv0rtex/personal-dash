// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Configuración central. Lee el .env con el loader nativo de Node y expone
// valores tipados. Todo lo opcional devuelve '' y la integración se desactiva sola.
import { existsSync } from 'node:fs';

if (existsSync('.env')) {
	try {
		process.loadEnvFile('.env');
	} catch {
		/* ya cargado */
	}
}

// Modo demo (DEMO=1): datos de ejemplo, sin login y de solo lectura. Los servicios de fuera
// (Google, Home Assistant, Proxmox, gastos) los imita un servidor local (demo/backends.ts).
export const DEMO = ['1', 'true', 'yes'].includes((process.env.DEMO ?? '').toLowerCase());
export const DEMO_PORT = Number(process.env.DEMO_PORT) || 3999;
if (DEMO) {
	const base = `http://127.0.0.1:${DEMO_PORT}`;
	Object.assign(process.env, {
		GOOGLE_CLIENT_ID: 'demo.apps.googleusercontent.com',
		GOOGLE_CLIENT_SECRET: 'demo',
		GOOGLE_API_BASE: `${base}/google`,
		GOOGLE_OAUTH_TOKEN_URL: `${base}/google/token`,
		GOOGLE_CALENDAR_IDS: 'primary,trabajo@demo,clases@demo,uni@demo',
		GOOGLE_MAPS_API_KEY: '',
		HA_URL: `${base}/ha`,
		HA_TOKEN: 'demo',
		HA_ENTITIES: 'light.salon,light.dormitorio,light.escritorio,switch.cafetera,sensor.temperatura_salon,sensor.humedad_salon',
		HA_NOTIFY_SERVICE: '',
		PROXMOX_URL: `${base}/pve`,
		PROXMOX_TOKEN_ID: 'demo@pve!dash',
		PROXMOX_TOKEN_SECRET: 'demo',
		PROXMOX_INSECURE: 'false',
		PROXMOX_IPS_URL: '',
		DISKS_URL: `${base}/agent`,
		DISKS_TOKEN: 'demo',
		GASTOS_URL: `${base}/gastos`,
		GASTOS_TOKEN: 'demo',
		GASTOS_INSECURE: 'false',
		GASTOS_EXCLUDE_ACCOUNT: '',
		TRIPVAULT_URL: `${base}/tripvault`,
		TRIPVAULT_TOKEN: 'demo',
		OPENGYM_URL: '',
		OPENGYM_TOKEN: '',
		TMDB_TOKEN: 'demo',
		TMDB_API_BASE: `${base}/tmdb`,
		APPLE_BOOKS_BASE: `${base}/libros`,
		APPLE_IMAGE_BASE: `${base}/img`,
		OPENLIBRARY_BASE: `${base}/openlibrary`,
		OPENLIBRARY_IMAGE_BASE: `${base}/img`,
		CLAUDE_CODE_OAUTH_TOKEN: 'demo',
		ANTHROPIC_API_KEY: '',
		AI_BACKEND: 'cli',
		TELEGRAM_BOT_TOKEN: '',
		OPENAI_API_KEY: '',
		VOICE_URL: '',
		VOICE_SECRET: '',
		TALLER_URL: '',
		TALLER_SECRET: '',
		// Solo cifra el diario de ejemplo
		ENCRYPTION_KEY: '0'.repeat(64),
		SYNCTHING_API_KEY: '',
		// Una carpeta de ejemplo (la llena demo/seed.ts)
		FILES_DIR: `${process.env.DATA_DIR || './data'}/dash`,
		PUSH_CALENDAR_ID: '',
		// Sin login, así que nada de tus carpetas: ni Dash ni el cerebro
		SYNC_DIR: '/demo-sin-archivos',
		CEREBRO_PATH: '',
		CEREBRO_INBOX_PATH: '',
		FEATURES_DEFAULT: 'all',
		LOGIN_USER: '',
		LOGIN_PASSWORD: '',
		LOGIN_PASSWORD_HASH: '',
		USER_NAME: process.env.USER_NAME || 'Alex',
		WEATHER_PLACES: process.env.WEATHER_PLACES || 'Zaragoza:41.6488:-0.8891'
	});
}

process.env.TZ ||= 'Europe/Madrid';

const str = (key: string, fallback = '') => (process.env[key] ?? fallback).trim();
const num = (key: string, fallback: number) => {
	const v = Number(process.env[key]);
	return Number.isFinite(v) && process.env[key] !== '' && process.env[key] !== undefined ? v : fallback;
};
const bool = (key: string, fallback = false) => {
	const v = process.env[key];
	if (v === undefined || v === '') return fallback;
	return ['1', 'true', 'yes', 'si', 'sí'].includes(v.toLowerCase());
};

export const config = {
	demo: DEMO,
	timezone: process.env.TZ!,
	dataDir: str('DATA_DIR', './data'),

	// Auth
	origin: str('ORIGIN', 'http://localhost:5173'),
	rpId: str('RP_ID', 'localhost'),
	rpName: str('RP_NAME', 'dash.'),
	userName: str('USER_NAME'),
	/** Una frase sobre ti para el asistente: «estudia Enfermería y vive en Gijón» */
	userAbout: str('USER_ABOUT'),
	/** Sale en /privacidad y /condiciones (Google lo pide para su pantalla de consentimiento) */
	contactEmail: str('CONTACT_EMAIL'),
	setupToken: str('SETUP_TOKEN'),
	// Con passkeys ya registradas, el SETUP_TOKEN no vale… salvo que pongas SETUP_RECOVERY=1 (recuperación)
	setupRecovery: str('SETUP_RECOVERY') === '1',
	// Usuario y contraseña (además de las passkeys). Vacío = solo passkey.
	loginUser: str('LOGIN_USER'),
	loginPasswordHash: str('LOGIN_PASSWORD_HASH'),
	loginPassword: str('LOGIN_PASSWORD'),
	sessionDays: num('SESSION_DAYS', 30),
	// Tope absoluto de una sesión aunque la uses a diario (la renovación no pasa de aquí)
	sessionMaxDays: num('SESSION_MAX_DAYS', 90),
	// Si el puerto solo escucha en esta máquina (DASH_BIND=127.0.0.1, lo que pone docker-compose), lo que llega es
	// cloudflared y su CF-Connecting-IP es la IP real de quien pide
	trustProxyHeader: ['127.0.0.1', 'localhost', '::1'].includes(str('DASH_BIND')),

	// Claude. Por defecto se usa Claude Code (CLI) con tu suscripción; la API es opcional.
	aiBackend: str('AI_BACKEND', 'auto').toLowerCase(),
	claudeBin: str('CLAUDE_BIN', 'claude'),
	// El token de `claude setup-token` (sk-ant-oat…) también vale si se pega por error en ANTHROPIC_API_KEY
	claudeCodeToken: str('CLAUDE_CODE_OAUTH_TOKEN') || (str('ANTHROPIC_API_KEY').startsWith('sk-ant-oat') ? str('ANTHROPIC_API_KEY') : ''),
	claudeCodeModel: str('CLAUDE_CODE_MODEL', 'sonnet'),
	claudeCodeSummaryModel: str('CLAUDE_CODE_SUMMARY_MODEL', 'haiku'),
	// Por dónde llega Claude Code (en esta misma máquina) a las herramientas del dashboard
	selfUrl: str('SELF_URL') || `http://127.0.0.1:${str('PORT') || '3000'}`,
	claudeCodeTimeout: num('CLAUDE_CODE_TIMEOUT', 120) * 1000,
	anthropicKey: str('ANTHROPIC_API_KEY').startsWith('sk-ant-oat') ? '' : str('ANTHROPIC_API_KEY'),
	assistantModel: str('ANTHROPIC_MODEL', 'claude-sonnet-5-6'),
	summaryModel: str('ANTHROPIC_SUMMARY_MODEL', 'claude-haiku-5-5'),

	// Google Calendar
	googleClientId: str('GOOGLE_CLIENT_ID'),
	googleClientSecret: str('GOOGLE_CLIENT_SECRET'),
	// POST /api/v1/push: el calendario de Google al que van los .ics que subes
	pushCalendarId: str('PUSH_CALENDAR_ID'),
	googleCalendars: str('GOOGLE_CALENDAR_IDS', 'primary')
		.split(',')
		.map((s) => s.trim())
		.filter(Boolean),
	googleMapsKey: str('GOOGLE_MAPS_API_KEY'),

	// Home Assistant
	haUrl: str('HA_URL').replace(/\/$/, ''),
	haToken: str('HA_TOKEN'),
	/** Antes, la lista por defecto. Ya solo se mira al traer los recordatorios de HA */
	haInboxList: str('HA_INBOX_LIST'),
	haNotifyService: str('HA_NOTIFY_SERVICE'),
	haEntities: str('HA_ENTITIES')
		.split(',')
		.map((s) => s.trim())
		.filter(Boolean),
	// Impresora de tickets (un script de HA que imprime: titulo, cabecera, mensaje, tareas, qr, origen, forzar)
	ticketScript: str('TICKET_SCRIPT', 'script.imprimir_ticket'),
	ticketSilence: str('TICKET_SILENCE', 'input_boolean.ticket_silencio'),

	// OpenAI: solo para pasar audio a texto (notas de voz)
	openaiKey: str('OPENAI_API_KEY'),
	openaiTranscribeModel: str('OPENAI_TRANSCRIBE_MODEL', 'gpt-4o-mini-transcribe'),
	openaiApi: str('OPENAI_API_BASE', 'https://api.openai.com/v1').replace(/\/$/, ''),

	// Servidor de voz (llamadas): URL pública del servicio y secreto compartido
	voiceUrl: str('VOICE_URL').replace(/\/$/, ''),
	voiceSecret: str('VOICE_SECRET'),

	// Taller: contenedor donde Claude Code desarrolla tus ideas (ver taller/)
	tallerUrl: str('TALLER_URL').replace(/\/$/, ''),
	tallerSecret: str('TALLER_SECRET'),
	// Syncthing: la carpeta Dash sincronizada con tu Mac (ver syncthing/)
	syncthingUrl: str('SYNCTHING_URL', 'http://syncthing:8384').replace(/\/$/, ''),
	syncthingKey: str('SYNCTHING_API_KEY'),
	// Funciones opcionales (Ajustes › Funciones): «all» = todas encendidas de serie; «base» = solo las básicas
	featuresDefault: (['all', 'base'].includes(str('FEATURES_DEFAULT')) ? str('FEATURES_DEFAULT') : 'none') as 'all' | 'base' | 'none',
	syncDir: str('SYNC_DIR', '/sync'),
	// Cerebro: tu vault de Obsidian (RAW, Wiki, Output) montado en el contenedor. Vacío = sin cerebro
	cerebroPath: str('CEREBRO_PATH').replace(/\/+$/, ''),
	// El raw/inbox del vault montado aparte, en escritura (el vault va en solo lectura). Vacío = <vault>/raw/inbox
	cerebroInboxPath: str('CEREBRO_INBOX_PATH').replace(/\/+$/, ''),
	// Archivos (/archivos): por defecto, esa misma carpeta Dash (lo que subas llega también al Mac)
	filesDir: str('FILES_DIR') || str('SYNC_DIR', '/sync'),
	filesMaxUploadMb: num('FILES_MAX_UPLOAD_MB', 20_480),

	// Telegram (avisos y apuntar cosas desde el móvil)
	telegramToken: str('TELEGRAM_BOT_TOKEN'),
	telegramChatId: str('TELEGRAM_CHAT_ID'),
	telegramApi: str('TELEGRAM_API_BASE', 'https://api.telegram.org').replace(/\/$/, ''),

	// Microsoft 365 (Outlook de la uni) para la bandeja de correo: app registrada en Azure (ver README)
	msClientId: str('MS_CLIENT_ID'),
	msClientSecret: str('MS_CLIENT_SECRET'),
	// organizations: cuentas de empresa o de universidad; common: también cuentas personales
	msTenant: str('MS_TENANT', 'organizations'),
	msAuthority: str('MS_AUTHORITY', 'https://login.microsoftonline.com').replace(/\/$/, ''),

	// Modelo que analiza el correo (rápido y barato: Haiku)
	mailModel: str('MAIL_MODEL', 'haiku'),

	// Tu web de gastos (token de API de larga duración generado en sus Ajustes)
	gastosUrl: str('GASTOS_URL').replace(/\/$/, ''),
	gastosToken: str('GASTOS_TOKEN'),
	gastosInsecure: bool('GASTOS_INSECURE', false),
	// La cuenta que se puede quitar con un botón en Gastos (p. ej. una que no cuenta para tu día a día)
	gastosExcludeAccount: str('GASTOS_EXCLUDE_ACCOUNT'),
	// Nombre del botón (si no, «Sin <cuenta>»)
	gastosExcludeLabel: str('GASTOS_EXCLUDE_LABEL'),

	// TripVault, tu web de viajes (el mismo token que pongas allí)
	tripvaultUrl: str('TRIPVAULT_URL').replace(/\/$/, ''),
	tripvaultToken: str('TRIPVAULT_TOKEN'),

	// openGym: además del aviso al terminar, leer lo que ya hay (token de solo lectura)
	opengymUrl: str('OPENGYM_URL').replace(/\/(api\/?)?$/, ''),
	opengymToken: str('OPENGYM_TOKEN'),

	// TMDB: director y duración de las pelis
	tmdbToken: str('TMDB_TOKEN'),

	// Proxmox
	pveUrl: str('PROXMOX_URL').replace(/\/$/, ''),
	pveTokenId: str('PROXMOX_TOKEN_ID'),
	pveTokenSecret: str('PROXMOX_TOKEN_SECRET'),
	pveInsecure: bool('PROXMOX_INSECURE', true),
	// IPs de las máquinas: por defecto se piden a Proxmox; o a un servicio tuyo que las dé en JSON
	pveIpsUrl: str('PROXMOX_IPS_URL').replace(/\/$/, ''),
	pveIpsToken: str('PROXMOX_IPS_TOKEN'),
	// Discos externos del host (disk-agent)
	disksUrl: str('DISKS_URL').replace(/\/$/, ''),
	disksToken: str('DISKS_TOKEN'),

	// Tiempo
	weatherPlaces: str('WEATHER_PLACES', 'Madrid:40.4168:-3.7038')
		.split(';')
		.map((p) => {
			const [name, lat, lon] = p.split(':');
			return { name, lat: Number(lat), lon: Number(lon) };
		})
		.filter((p) => p.name && Number.isFinite(p.lat) && Number.isFinite(p.lon))
};

/**
 * Con qué habla la IA:
 * - 'cli': ejecuta Claude Code (`claude -p`) en el servidor con tu suscripción.
 * - 'api': API de Anthropic de pago (ANTHROPIC_API_KEY).
 * - 'off': sin IA.
 * En modo auto: CLI si hay CLAUDE_CODE_OAUTH_TOKEN, si no API si hay key, si no nada.
 */
export function aiBackend(): 'cli' | 'api' | 'off' {
	const b = config.aiBackend;
	if (b === 'off' || b === 'none') return 'off';
	if (b === 'cli' || b === 'claude-code' || b === 'claude_code') return 'cli';
	if (b === 'api') return config.anthropicKey ? 'api' : 'off';
	if (config.claudeCodeToken) return 'cli';
	if (config.anthropicKey) return 'api';
	return 'off';
}

export const integrations = {
	claude: () => aiBackend() !== 'off',
	google: () => !!(config.googleClientId && config.googleClientSecret),
	ha: () => !!(config.haUrl && config.haToken),
	proxmox: () => !!(config.pveUrl && config.pveTokenId && config.pveTokenSecret),
	maps: () => !!config.googleMapsKey,
	telegram: () => !!config.telegramToken,
	voice: () => !!config.openaiKey,
	call: () => !!(config.voiceUrl && config.voiceSecret),
	mcp: () => config.voiceSecret.length >= 24,
	taller: () => !!config.tallerUrl && config.tallerSecret.length >= 24,
	sync: () => config.syncthingKey.length >= 16,
	cerebro: () => !!config.cerebroPath,
	gastos: () => !!(config.gastosUrl && config.gastosToken),
	opengym: () => !!(config.opengymUrl && config.opengymToken),
	tripvault: () => !!(config.tripvaultUrl && config.tripvaultToken),
	tmdb: () => !!config.tmdbToken,
	haNotify: () => !!(config.haUrl && config.haToken && config.haNotifyService)
};

/** Cómo llama el asistente al dueño del dashboard en sus instrucciones (USER_NAME) */
export const OWNER = config.userName || 'tu usuario';
