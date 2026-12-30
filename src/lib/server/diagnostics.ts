// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Diagnóstico: una comprobación de verdad (llamando a cada servicio) de todo lo que usa el
// dashboard, con qué falla y cómo arreglarlo. Ajustes › Diagnóstico.
import { existsSync, readdirSync, statSync, statfsSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { aiBackend, config, integrations } from './config';
import { db } from './db';
import { feature, featureStates } from './features';
import { lastTick } from './errlog';

export type CheckState = 'ok' | 'warn' | 'error' | 'off';
export type Check = {
	id: string;
	group: 'Sistema' | 'Claude' | 'Calendario y mapas' | 'Casa y servidores' | 'Avisos' | 'Voz y taller' | 'Datos';
	name: string;
	state: CheckState;
	/** Qué ha visto */
	detail: string;
	/** Qué hacer si no está bien */
	fix?: string;
	ms?: number;
};

type Probe = Omit<Check, 'id' | 'group' | 'name' | 'ms'>;
const ok = (detail: string): Probe => ({ state: 'ok', detail });
const off = (detail: string, fix?: string): Probe => ({ state: 'off', detail, fix });
const warn = (detail: string, fix?: string): Probe => ({ state: 'warn', detail, fix });
const bad = (detail: string, fix?: string): Probe => ({ state: 'error', detail, fix });
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 220);

async function probe(id: string, group: Check['group'], name: string, fn: () => Promise<Probe> | Probe): Promise<Check> {
	const t = Date.now();
	let p: Probe;
	try {
		p = await Promise.race([Promise.resolve().then(fn), new Promise<Probe>((r) => setTimeout(() => r(bad('No responde (más de 8 s)')), 8000))]);
	} catch (e) {
		p = bad(msg(e));
	}
	return { id, group, name, ...p, ms: Date.now() - t };
}

const ago = (t: number) => {
	const m = Math.round((Date.now() - t) / 60_000);
	return m < 1 ? 'ahora mismo' : m < 60 ? `hace ${m} min` : m < 1440 ? `hace ${Math.round(m / 60)} h` : `hace ${Math.round(m / 1440)} días`;
};
const gb = (b: number) => `${(b / 1024 ** 3).toFixed(1)} GB`;

function cliVersion(): Promise<string> {
	return new Promise((resolve, reject) => {
		const c = execFile(config.claudeBin, ['--version'], { timeout: 6000 }, (err, stdout) => (err ? reject(err) : resolve(String(stdout).trim().split('\n')[0])));
		c.stdin?.end();
	});
}

export async function runChecks(requestOrigin?: string): Promise<Check[]> {
	const checks: Promise<Check>[] = [];
	const add = (id: string, group: Check['group'], name: string, fn: () => Promise<Probe> | Probe) => checks.push(probe(id, group, name, fn));

	// ---- Sistema ----
	add('origin', 'Sistema', 'Dirección pública', () => {
		if (requestOrigin && requestOrigin !== config.origin) return bad(`Entras por ${requestOrigin} pero ORIGIN es ${config.origin}`, 'Pon en ORIGIN (y RP_ID) la dirección exacta por la que entras: si no, fallan las passkeys y guardar cambios.');
		if (!config.origin.startsWith('https://') && !/\/\/(localhost|127\.0\.0\.1)/.test(config.origin)) return warn(`${config.origin} no va por HTTPS`, 'Las passkeys solo funcionan con HTTPS (o en localhost).');
		return ok(config.origin);
	});
	add('login', 'Sistema', 'Acceso', () => {
		const n = (db.prepare("SELECT COUNT(*) AS n FROM credentials WHERE kind = 'passkey'").get() as { n: number }).n;
		if (!n) return config.loginUser ? warn('Sin passkeys: solo usuario y contraseña', 'Registra una passkey en Ajustes › Passkeys y sesión.') : bad('No hay ninguna passkey registrada', 'Entra en /login?setup con el SETUP_TOKEN.');
		if (n === 1) return warn('Solo tienes una passkey', 'Añade otra desde un segundo dispositivo, por si pierdes esta.');
		return ok(`${n} passkeys${config.setupToken ? ' · SETUP_TOKEN sigue puesto (puedes vaciarlo)' : ''}`);
	});
	add('db', 'Sistema', 'Base de datos y disco', () => {
		const file = join(config.dataDir, 'vida.db');
		const size = existsSync(file) ? statSync(file).size : 0;
		db.prepare('SELECT 1').get();
		let free = '';
		try {
			const fs = statfsSync(config.dataDir);
			const f = fs.bavail * fs.bsize;
			if (f < 500 * 1024 ** 2) return bad(`Quedan ${gb(f)} libres en el disco de datos`, 'Libera espacio: sin sitio la base de datos deja de guardar.');
			free = ` · ${gb(f)} libres`;
		} catch {
			/* sin statfs */
		}
		return ok(`${(size / 1024 ** 2).toFixed(1)} MB${free}`);
	});
	add('backup', 'Sistema', 'Copias de seguridad', () => {
		const dir = join(config.dataDir, 'backups');
		const files = existsSync(dir) ? readdirSync(dir).map((f) => statSync(join(dir, f)).mtimeMs) : [];
		if (!files.length) return warn('No hay ninguna copia', 'Programa en el host: docker compose exec -T dashboard node scripts/backup.mjs (ver README › Mantenimiento).');
		const last = Math.max(...files);
		return Date.now() - last > 8 * 86_400_000 ? warn(`La última es de ${ago(last)}`, 'Ponla en el cron del servidor para que se haga cada noche.') : ok(`${files.length} copias · la última, ${ago(last)}`);
	});
	add('scheduler', 'Sistema', 'Tareas en segundo plano', () => {
		const t = lastTick();
		if (!t) return warn('Aún no ha dado la primera ronda', 'Arranca medio minuto después de encender el dashboard.');
		return Date.now() - t > 3 * 60_000 ? bad(`La última ronda fue ${ago(t)}`, 'Reinicia el contenedor: docker compose restart dashboard.') : ok(`Última ronda ${ago(t)} · avisos, correo, llamadas…`);
	});
	add('features', 'Sistema', 'Funciones encendidas', async () => {
		const st = await featureStates();
		const missing = st.filter((f) => f.on && f.ready === false);
		const on = st.filter((f) => f.on).length;
		return missing.length ? warn(`${on} encendidas; sin configurar: ${missing.map((f) => f.label).join(', ')}`, 'Mira qué le falta a cada una en Ajustes › Funciones, o apágalas.') : ok(`${on} de ${st.length} encendidas, todas configuradas`);
	});

	// ---- Claude ----
	add('claude', 'Claude', 'Claude', async () => {
		const b = aiBackend();
		if (b === 'off') return bad('Sin configurar', 'Pon CLAUDE_CODE_OAUTH_TOKEN en el .env (sale de `claude setup-token`).');
		if (b === 'api') return ok(`API de Anthropic · ${config.assistantModel}`);
		let v: string;
		try {
			v = await cliVersion();
		} catch (e) {
			return bad(`No puedo ejecutar Claude Code (${msg(e)})`, 'Reconstruye la imagen: docker compose up -d --build.');
		}
		const lastOk = db.prepare("SELECT at FROM usage_events WHERE service = 'claude' ORDER BY at DESC LIMIT 1").get() as { at: number } | undefined;
		return ok(`Claude Code ${v} con tu suscripción · ${lastOk ? `último uso ${ago(lastOk.at)}` : 'aún sin usar'}`);
	});

	// ---- Calendario y mapas ----
	add('google', 'Calendario y mapas', 'Google Calendar', async () => {
		if (!integrations.google()) return off('Sin configurar', 'GOOGLE_CLIENT_ID y GOOGLE_CLIENT_SECRET en el .env.');
		const g = await import('./integrations/google');
		if (!g.isConnected()) return bad('Falta autorizar la cuenta', 'Pulsa Conectar en Ajustes › Integraciones y aspecto.');
		try {
			const meta = await g.calendarMeta();
			const missing = config.googleCalendars.filter((id) => id !== 'primary' && !meta.has(id));
			return missing.length ? warn(`Conectado, pero no encuentro: ${missing.join(', ')}`, 'Revisa GOOGLE_CALENDAR_IDS: ese calendario no existe o no es de esta cuenta.') : ok(`Conectado · ${meta.size} calendarios`);
		} catch (e) {
			return bad(msg(e), 'Si pide volver a conectar cada semana, publica la app OAuth (README › Google Calendar).');
		}
	});
	add('maps', 'Calendario y mapas', 'Tráfico en directo', () => {
		if (!feature('traslados')) return off('Traslados está apagado');
		if (!integrations.maps()) return off('Sin clave: usa una estimación', 'Opcional: GOOGLE_MAPS_API_KEY con la Routes API.');
		return ok('Routes API configurada');
	});
	add('weather', 'Calendario y mapas', 'Tiempo', async () => {
		const { weather } = await import('./integrations/weather');
		const w = await weather();
		return ok(`Open-Meteo · ${w[0].place}`);
	});

	// ---- Casa y servidores ----
	add('ha', 'Casa y servidores', 'Home Assistant', async () => {
		if (!integrations.ha()) return off('Sin configurar', 'HA_URL y HA_TOKEN en el .env.');
		const res = await fetch(`${config.haUrl}/api/`, { headers: { authorization: `Bearer ${config.haToken}` }, signal: AbortSignal.timeout(6000) });
		if (res.status === 401) return bad('El token no vale (401)', 'Crea otro token de larga duración en tu perfil de Home Assistant.');
		if (!res.ok) return bad(`Responde ${res.status}`);
		if (config.haNotifyService) {
			const ha = await import('./integrations/homeassistant');
			const [d, s] = config.haNotifyService.split('.');
			if (!(await ha.hasService(d, s).catch(() => true))) return warn(`Conectado, pero no existe ${config.haNotifyService}`, 'Revisa HA_NOTIFY_SERVICE (búscalo en HA › Herramientas para desarrolladores › Acciones).');
		}
		return ok(config.haUrl);
	});
	add('proxmox', 'Casa y servidores', 'Proxmox', async () => {
		if (!integrations.proxmox()) return off('Sin configurar', 'PROXMOX_URL y el token en el .env.');
		if (!feature('homelab')) return off('Homelab está apagado');
		const { homelab } = await import('./integrations/proxmox');
		const h = await homelab();
		return ok(`${h.nodes.length} nodos · ${h.guests.running} de ${h.guests.total} máquinas encendidas`);
	});
	add('disks', 'Casa y servidores', 'Discos externos', async () => {
		if (!config.disksUrl) return off('Sin configurar', 'Opcional: disk-agent en el host de Proxmox.');
		const res = await fetch(`${config.disksUrl}/disks`, { headers: { authorization: `Bearer ${config.disksToken}` }, signal: AbortSignal.timeout(6000) });
		return res.ok ? ok('disk-agent responde') : bad(`disk-agent responde ${res.status}`, 'Revisa DISKS_TOKEN y que la IP del dashboard esté en "allow".');
	});

	// ---- Avisos ----
	add('reminders', 'Avisos', 'Recordatorios', async () => {
		if (!feature('recordatorios')) return off('Apagados en Ajustes › Funciones');
		const { importPending } = await import('./reminders-import');
		const { todoLists } = await import('./reminders');
		const pending = importPending();
		if (pending !== null) return warn('Falta traer recordatorios de Home Assistant', pending || 'Se reintenta cada minuto.');
		const lists = todoLists();
		return ok(`${lists.length} listas · ${lists.flatMap((l) => l.items).filter((i) => i.status === 'needs_action').length} pendientes`);
	});
	add('telegram', 'Avisos', 'Telegram', async () => {
		if (!integrations.telegram()) return off('Sin configurar', 'TELEGRAM_BOT_TOKEN (de @BotFather).');
		const res = await fetch(`${config.telegramApi}/bot${config.telegramToken}/getMe`, { signal: AbortSignal.timeout(6000) });
		const j = (await res.json().catch(() => null)) as { ok?: boolean; result?: { username?: string } } | null;
		if (!j?.ok) return bad('El token del bot no vale', 'Copia otra vez el token de @BotFather.');
		return config.telegramChatId ? ok(`@${j.result?.username}`) : warn(`@${j.result?.username} · falta TELEGRAM_CHAT_ID`, 'Escríbele /start al bot y pon el número que conteste.');
	});
	add('notify', 'Avisos', 'Canales de aviso', async () => {
		const { activeChannels, CHANNEL_LABEL } = await import('./notify');
		const ch = activeChannels();
		return ch.length ? ok(ch.map((c) => CHANNEL_LABEL[c]).join(', ')) : warn('Ninguno activo: no te llegará ningún aviso', 'Configura Telegram o HA_NOTIFY_SERVICE y actívalo en Ajustes › Avisos.');
	});

	// ---- Voz y taller ----
	add('stt', 'Voz y taller', 'Voz a texto (OpenAI)', async () => {
		if (!config.openaiKey) return off('Sin configurar', 'OPENAI_API_KEY: micrófono del chat, notas de voz y llamadas.');
		const res = await fetch(`${config.openaiApi}/models/${config.openaiTranscribeModel}`, { headers: { authorization: `Bearer ${config.openaiKey}` }, signal: AbortSignal.timeout(6000) });
		return res.ok ? ok(config.openaiTranscribeModel) : bad(res.status === 401 ? 'La clave no vale (401)' : `Responde ${res.status}`, 'Revisa OPENAI_API_KEY y que la cuenta tenga saldo.');
	});
	add('voz', 'Voz y taller', 'Servidor de voz', async () => {
		if (!integrations.call()) return off('Sin configurar', 'Perfil voz y VOICE_SECRET.');
		if (!feature('llamadas')) return off('Llamadas está apagado');
		const { voiceHealth } = await import('./voice-health');
		const h = await voiceHealth();
		if (!h.reachable) return bad('No responde', 'Mira docker compose logs voz.');
		if (h.phone?.startsWith('falta')) return warn(`Responde · teléfono: ${h.phone}`, 'Ponlo en el .env de voz. El PIN se pide en todas las llamadas.');
		return h.outbound && h.outbound !== 'ok' ? warn(`Responde · teléfono: ${h.outbound}`, 'Para que te llame: TWILIO_NUMBER y el país en Geo permissions.') : ok(`Responde${h.phone ? ` · teléfono ${h.phone}` : ''}`);
	});
	add('taller', 'Voz y taller', 'Taller', async () => {
		if (!integrations.taller()) return off('Sin configurar', 'Perfil taller y TALLER_SECRET (24 caracteres o más).');
		if (!feature('taller')) return off('Taller está apagado');
		const { tallerHealth } = await import('./taller');
		const h = await tallerHealth();
		if (!h?.ok) return bad('No responde', 'Mira docker compose logs taller (necesita poder montar su cortafuegos).');
		return ok(h.busy ? `Trabajando · ${h.queued} en cola` : 'Libre');
	});
	add('sync', 'Voz y taller', 'Tu Mac (Syncthing)', async () => {
		if (!integrations.sync()) return off('Sin configurar', 'Perfil sync y SYNCTHING_API_KEY.');
		if (!feature('mac')) return off('Tu Mac está apagado');
		const { syncStatus } = await import('./sync');
		const s = await syncStatus();
		if (!s.ok) return bad(s.error);
		const linked = s.devices.filter((d) => d.shared);
		if (!linked.length) return warn('Sin ningún ordenador vinculado', 'Vincúlalo en Ajustes › Tu Mac.');
		if (s.folder.conflicts.length) return warn(`${s.folder.conflicts.length} archivos con conflicto`, 'Están en Ajustes › Tu Mac.');
		return ok(`${linked.length} vinculado${linked.length > 1 ? 's' : ''} · ${s.folder.files} archivos`);
	});

	// ---- Datos ----
	add('mail', 'Datos', 'Correo', async () => {
		if (!feature('correo')) return off('Correo está apagado');
		const m = await import('./mail');
		if (!m.mailEnabled()) return off('Sin cuentas', 'Añade una en Ajustes › Correo.');
		if (!process.env.ENCRYPTION_KEY) return bad('Falta ENCRYPTION_KEY', 'Genera una con openssl rand -hex 32.');
		const r = await m.mailList({ limit: 1 });
		return r.errors.length ? bad(r.errors.map((e) => `${e.name}: ${e.message}`).join(' · ').slice(0, 220), 'Revisa la contraseña de esa cuenta en Ajustes › Correo.') : ok(`${m.listAccounts().length} cuentas conectadas`);
	});
	add('gastos', 'Datos', 'Gastos', async () => {
		if (!feature('gastos')) return off('Gastos está apagado');
		if (!integrations.gastos()) return off('Sin configurar', 'GASTOS_URL y GASTOS_TOKEN.');
		const { monthCard } = await import('./integrations/gastos');
		await monthCard();
		return ok(config.gastosUrl);
	});
	add('tripvault', 'Datos', 'TripVault (viajes)', async () => {
		if (!integrations.tripvault()) return off('Sin configurar', 'TRIPVAULT_URL y TRIPVAULT_TOKEN.');
		const { trips } = await import('./integrations/tripvault');
		return ok(`${(await trips()).length} viajes`);
	});
	add('opengym', 'Datos', 'openGym (entrenos)', async () => {
		if (!integrations.opengym()) return off('Sin configurar', 'OPENGYM_URL y OPENGYM_TOKEN, para traer los entrenos de antes. El aviso al terminar funciona igual.');
		const { tokenInfo } = await import('./integrations/opengym');
		const t = await tokenInfo();
		if (!t.workouts) return warn('El token no ve tus entrenos', 'Crea otro con «Entrenos» y «Planes» en «Ver».');
		const days = t.exp ? Math.ceil((t.exp - Date.now()) / 86_400_000) : null;
		if (days !== null && days <= 14) return warn(`El token caduca en ${days} días`, 'Crea otro en openGym, en Ajustes › Integraciones › Tokens de API.');
		const n = (db.prepare('SELECT COUNT(*) AS n FROM workouts').get() as { n: number }).n;
		return t.plans ? ok(`${n} entrenos`) : warn(`${n} entrenos, sin tu plan semanal`, 'Al token le falta «Planes» en «Ver».');
	});
	add('tmdb', 'Datos', 'TMDB (pelis)', async () => {
		if (!integrations.tmdb()) return off('Sin configurar', 'TMDB_TOKEN, para rellenar director y duración.');
		const { searchFilms } = await import('./integrations/tmdb');
		return (await searchFilms('Matrix')).length ? ok('Responde') : warn('Responde sin pelis');
	});
	add('books', 'Datos', 'Portadas de libros', async () => {
		const { searchBooks } = await import('./integrations/books');
		return (await searchBooks('Dune')).length ? ok('Responde') : warn('Responde sin portadas');
	});
	add('news', 'Datos', 'Noticias', async () => {
		if (!feature('noticias')) return off('Noticias está apagado');
		const n = (db.prepare('SELECT COUNT(*) AS n FROM feeds').get() as { n: number }).n;
		return n ? ok(`${n} fuentes`) : warn('Sin fuentes', 'Añade alguna en Ajustes › Fuentes de noticias.');
	});

	return Promise.all(checks);
}
