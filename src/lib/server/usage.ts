// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Consumo: cuánto se usa Claude (tokens) y cuánto cuestan la transcripción, la voz y el
// teléfono. Lo apuntan el chat, el resumen, el correo, la memoria, el dictado y el servidor de voz
// (al colgar cada llamada). Se ve en Ajustes › Consumo.
//
// Dos tipos de gasto:
// - Real (pagas por uso): OpenAI, ElevenLabs, Twilio y Claude si va con API key.
// - Suscripción: Claude con tu suscripción no se paga por uso; se apunta lo que costaría
//   con la API (lo calcula Claude Code) para que veas cuánto lo aprovechas y el ritmo.
import { config } from './config';
import { db, getSetting, setSetting } from './db';
import { addDays, localParts, localToDate } from '#lib/time.ts';
import { alive, parseLimits, pressure, type RealLimits } from './limit-rules';

export type UsageSource = 'chat' | 'chat_limpio' | 'taller' | 'telegram' | 'app' | 'llamada_agente' | 'resumen' | 'repaso' | 'bibliotecario' | 'busqueda' | 'tars' | 'noticias' | 'correo' | 'memoria' | 'dictado' | 'telegram_voz' | 'llamada_web' | 'llamada_tel' | 'recado' | 'altavoz' | 'estudio' | 'otros';
export type UsageService = 'claude' | 'stt' | 'tts' | 'twilio';

export const SOURCE_LABEL: Record<UsageSource, string> = {
	chat: 'Chat de la web',
	chat_limpio: 'Chat limpio (sin contexto)',
	taller: 'Taller (ideas que desarrolla Claude)',
	telegram: 'Chat de Telegram',
	app: 'Apps',
	resumen: 'Resumen del día',
	repaso: 'Repaso semanal',
	bibliotecario: 'Bibliotecario del cerebro',
	busqueda: 'Búsquedas en internet',
	tars: 'Iniciativa de TARS',
	noticias: 'Resumen de noticias',
	correo: 'Correo (importantes y resúmenes)',
	memoria: 'Memoria (lo que aprende y resúmenes)',
	dictado: 'Dictado en la web',
	telegram_voz: 'Notas de voz de Telegram',
	llamada_web: 'Llamadas desde la web',
	llamada_tel: 'Llamadas por teléfono',
	recado: 'Recados',
	altavoz: 'Altavoz de casa (Home Assistant)',
	llamada_agente: 'Llamadas en tu nombre',
	estudio: 'Capturas que explica',
	otros: 'Otros'
};
const SOURCES = Object.keys(SOURCE_LABEL) as UsageSource[];

export const SERVICE_LABEL: Record<UsageService, string> = {
	claude: 'Claude',
	stt: 'Transcripción (OpenAI)',
	tts: 'Voz (ElevenLabs / OpenAI)',
	twilio: 'Teléfono (Twilio)'
};

export type UsageEvent = {
	service: UsageService;
	model?: string | null;
	input_tokens?: number;
	output_tokens?: number;
	cache_read?: number;
	cache_write?: number;
	/** Segundos (transcripción, teléfono) o caracteres (voz) */
	units?: number | null;
	cost_usd?: number | null;
	/** Claude con suscripción: el coste es lo que sería con la API, no lo que pagas */
	subscription?: boolean;
};

/** Lo que da Claude Code por modelo (modelUsage). Sin coste si se ha cortado a medias: se calcula. */
export type ModelUsage = Record<string, { inputTokens?: number; outputTokens?: number; cacheReadInputTokens?: number; cacheCreationInputTokens?: number; costUSD?: number }> | null | undefined;
export const claudeEvents = (u: ModelUsage): UsageEvent[] =>
	Object.entries(u ?? {}).map(([model, x]) => ({
		service: 'claude',
		model,
		input_tokens: x.inputTokens,
		output_tokens: x.outputTokens,
		cache_read: x.cacheReadInputTokens,
		cache_write: x.cacheCreationInputTokens,
		cost_usd: x.costUSD,
		subscription: !!config.claudeCodeToken
	}));

const int = (v: unknown) => Math.max(0, Math.round(Number(v) || 0));

export function recordUsage(source: string, events: UsageEvent[], ref?: string | null, at = Date.now()) {
	const src = (SOURCES as string[]).includes(source) ? source : 'otros';
	const ins = db.prepare(
		`INSERT INTO usage_events (at, source, service, model, input_tokens, output_tokens, cache_read, cache_write, units, cost_usd, subscription, ref)
		 VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`
	);
	db.transaction(() => {
		for (const e of events.slice(0, 20)) {
			if (!['claude', 'stt', 'tts', 'twilio'].includes(e.service)) continue;
			const units = e.units === null || e.units === undefined || !Number.isFinite(Number(e.units)) ? null : Math.max(0, Number(e.units));
			let cost = e.cost_usd === null || e.cost_usd === undefined || !Number.isFinite(Number(e.cost_usd)) ? null : Math.max(0, Number(e.cost_usd));
			// Una respuesta cortada llega con los tokens, pero sin precio
			if (cost === null && e.service === 'claude' && e.model)
				cost = claudeApiCost(String(e.model), { input_tokens: int(e.input_tokens), output_tokens: int(e.output_tokens), cache_read_input_tokens: int(e.cache_read), cache_creation_input_tokens: int(e.cache_write) });
			ins.run(
				at,
				src,
				e.service,
				e.model ? String(e.model).slice(0, 80) : null,
				int(e.input_tokens),
				int(e.output_tokens),
				int(e.cache_read),
				int(e.cache_write),
				units,
				cost,
				e.subscription ? 1 : 0,
				ref ? String(ref).slice(0, 80) : null
			);
		}
	})();
}

// ---- Precios ------------------------------------------------------------------------

/** Claude por API (dólares por millón de tokens: entrada, salida). Solo se usa sin Claude Code. */
function claudePrice(model: string): [number, number] {
	const m = model.toLowerCase();
	if (/opus-4-[01]|opus-4$|opus-4-2025/.test(m)) return [15, 75];
	if (/opus-5-[56]/.test(m)) return [4, 20];
	if (m.includes('opus')) return [5, 25];
	if (/sonnet-5-[56]/.test(m)) return [2, 10];
	if (m.includes('haiku-5')) return [0.1, 0.5];
	if (m.includes('haiku-3')) return [0.8, 4];
	if (m.includes('haiku')) return [1, 5];
	return [3, 15];
}

/** Lo que cuesta una respuesta de la API de Anthropic (con caché: escribir ×1,25 y leer ×0,1). */
export function claudeApiCost(model: string, u: { input_tokens?: number | null; output_tokens?: number | null; cache_read_input_tokens?: number | null; cache_creation_input_tokens?: number | null }) {
	const [pin, pout] = claudePrice(model);
	return (
		((u.input_tokens ?? 0) * pin + (u.output_tokens ?? 0) * pout + (u.cache_creation_input_tokens ?? 0) * pin * 1.25 + (u.cache_read_input_tokens ?? 0) * pin * 0.1) / 1e6
	);
}

/** Respuesta de la API de Anthropic (modo API, de pago). */
export function recordApiUsage(
	source: string,
	model: string,
	u: { input_tokens?: number | null; output_tokens?: number | null; cache_read_input_tokens?: number | null; cache_creation_input_tokens?: number | null } | null | undefined,
	ref?: string
) {
	if (!u) return;
	try {
		recordUsage(
			source,
			[
				{
					service: 'claude',
					model,
					input_tokens: u.input_tokens ?? 0,
					output_tokens: u.output_tokens ?? 0,
					cache_read: u.cache_read_input_tokens ?? 0,
					cache_write: u.cache_creation_input_tokens ?? 0,
					cost_usd: claudeApiCost(model, u)
				}
			],
			ref
		);
	} catch (e) {
		console.warn('[consumo]', e instanceof Error ? e.message : e);
	}
}

export type Prices = {
	/** Cuota mensual de la suscripción de Claude, en euros (gasto real fijo) */
	subscriptionEur: number;
	/** Euros por dólar, para sumar el gasto en dólares a la cuota (aproximado) */
	usdEur: number;
	/** ElevenLabs: dólares por 1.000 caracteres */
	eleven: number;
	/** OpenAI transcripción: dólares por minuto */
	stt: number;
	/** OpenAI voz de respaldo: dólares por minuto (se estima por caracteres) */
	openaiTts: number;
};
const DEFAULT_PRICES: Prices = { subscriptionEur: 21.78, usdEur: 0.86, eleven: 0.05, stt: 0.003, openaiTts: 0.015 };
const CHARS_PER_MIN = 900; // lo que se dice en un minuto, más o menos

export function prices(): Prices {
	try {
		return { ...DEFAULT_PRICES, ...(JSON.parse(getSetting('usage.prices', '{}')) as Partial<Prices>) };
	} catch {
		return DEFAULT_PRICES;
	}
}

export function savePrices(p: Partial<Prices>) {
	const cur = prices();
	for (const k of Object.keys(DEFAULT_PRICES) as (keyof Prices)[]) {
		const v = p[k];
		if (v === undefined) continue;
		const n = Number(v);
		if (!Number.isFinite(n) || n < 0 || n > (k === 'subscriptionEur' ? 1000 : 10)) throw new Error('Precio no válido');
		cur[k] = n;
	}
	setSetting('usage.prices', JSON.stringify(cur));
}

type Row = {
	id: number;
	at: number;
	source: UsageSource;
	service: UsageService;
	model: string | null;
	input_tokens: number;
	output_tokens: number;
	cache_read: number;
	cache_write: number;
	units: number | null;
	cost_usd: number | null;
	subscription: number;
	ref: string | null;
};

/** Coste de un evento en dólares (transcripción y voz se calculan con los precios de ajustes). */
function costOf(r: Row, p: Prices): number {
	if (r.service === 'stt') return ((r.units ?? 0) / 60) * (/whisper|gpt-4o-transcribe/.test(r.model ?? '') ? p.stt * 2 : p.stt);
	if (r.service === 'tts') return (r.model ?? '').startsWith('eleven') ? ((r.units ?? 0) / 1000) * p.eleven : ((r.units ?? 0) / CHARS_PER_MIN) * p.openaiTts;
	return r.cost_usd ?? 0;
}

// ---- Resumen del mes -------------------------------------------------------------------

type Bucket = { paid: number; subscription: number; tokens: number; sttSec: number; ttsChars: number; phoneSec: number };
const bucket = (): Bucket => ({ paid: 0, subscription: 0, tokens: 0, sttSec: 0, ttsChars: 0, phoneSec: 0 });

function add(b: Bucket, r: Row, cost: number) {
	if (r.subscription) b.subscription += cost;
	else b.paid += cost;
	if (r.service === 'claude') b.tokens += r.input_tokens + r.output_tokens + r.cache_read + r.cache_write;
	if (r.service === 'stt') b.sttSec += r.units ?? 0;
	if (r.service === 'tts') b.ttsChars += r.units ?? 0;
	if (r.service === 'twilio') b.phoneSec += r.units ?? 0;
}

export function monthBounds(month: string): { from: number; to: number; days: string[] } {
	const first = `${month}-01`;
	const [y, m] = month.split('-').map(Number);
	const next = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`;
	const days: string[] = [];
	for (let d = first; d < next; d = addDays(d, 1)) days.push(d);
	return { from: localToDate(first, '00:00').getTime(), to: localToDate(next, '00:00').getTime(), days };
}

export function usageMonth(month = localParts().date.slice(0, 7)) {
	if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error('Mes no válido');
	const { from, to, days } = monthBounds(month);
	const p = prices();
	const rows = db.prepare('SELECT * FROM usage_events WHERE at >= ? AND at < ? ORDER BY at').all(from, to) as Row[];

	const total = bucket();
	const claude = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
	const bySource = new Map<UsageSource, Bucket & { refs: Set<string> }>();
	const byService = new Map<UsageService, Bucket>();
	const byDay = new Map<string, Bucket>(days.map((d) => [d, bucket()]));
	const groups = new Map<string, { ref: string; at: number; source: UsageSource; b: Bucket; pendingPhone: boolean }>();
	let pendingPhone = 0;

	for (const r of rows) {
		const cost = costOf(r, p);
		add(total, r, cost);
		if (r.service === 'claude') {
			claude.input += r.input_tokens;
			claude.output += r.output_tokens;
			claude.cacheRead += r.cache_read;
			claude.cacheWrite += r.cache_write;
		}
		const s = bySource.get(r.source) ?? { ...bucket(), refs: new Set<string>() };
		add(s, r, cost);
		s.refs.add(r.ref ?? `#${r.id}`);
		bySource.set(r.source, s);
		const sv = byService.get(r.service) ?? bucket();
		add(sv, r, cost);
		byService.set(r.service, sv);
		const day = byDay.get(localParts(new Date(r.at)).date);
		if (day) add(day, r, cost);
		const key = r.ref ?? `#${r.id}`;
		const g = groups.get(key) ?? { ref: key, at: r.at, source: r.source, b: bucket(), pendingPhone: false };
		add(g.b, r, cost);
		if (r.service === 'twilio' && r.cost_usd === null) {
			g.pendingPhone = true;
			pendingPhone++;
		}
		groups.set(key, g);
	}

	return {
		month,
		prices: p,
		total,
		claude,
		pendingPhone,
		bySource: SOURCES.filter((s) => bySource.has(s)).map((s) => {
			const { refs, ...b } = bySource.get(s)!;
			return { source: s, label: SOURCE_LABEL[s], count: refs.size, ...b };
		}),
		byService: (Object.keys(SERVICE_LABEL) as UsageService[]).filter((s) => byService.has(s)).map((s) => ({ service: s, label: SERVICE_LABEL[s], ...byService.get(s)! })),
		days: days.map((d) => ({ date: d, ...byDay.get(d)! })),
		recent: [...groups.values()]
			.sort((a, b) => b.at - a.at)
			.slice(0, 25)
			.map((g) => ({ ref: g.ref, at: g.at, source: g.source, label: SOURCE_LABEL[g.source], pendingPhone: g.pendingPhone, ...g.b }))
	};
}

/** Meses con datos (para el selector). */
export function usageMonths(): string[] {
	const r = db.prepare('SELECT MIN(at) AS a FROM usage_events').get() as { a: number | null };
	const now = localParts().date.slice(0, 7);
	if (!r.a) return [now];
	const out: string[] = [];
	let m = localParts(new Date(r.a)).date.slice(0, 7);
	while (m <= now && out.length < 36) {
		out.push(m);
		const [y, mm] = m.split('-').map(Number);
		m = mm === 12 ? `${y + 1}-01` : `${y}-${String(mm + 1).padStart(2, '0')}`;
	}
	return out.reverse();
}

// ---- Límites de la suscripción de Claude ------------------------------------------------
// La suscripción va por ventanas: una «sesión» de 5 horas que empieza con el primer mensaje y
// un tope semanal. Anthropic no publica cuánto es cada tope, así que se estima: el límite es lo
// que dijo tu plan una vez (calibrar con el % que ves en claude.ai) o el que pongas a mano, en
// dólares de equivalente API. Ojo: el % real cuenta todo lo de tu cuenta (claude.ai, Claude
// Code…); aquí solo se ve lo que gasta el dashboard.

export type ClaudeLimits = { session: number | null; week: number | null };
const SESSION_MS = 5 * 3_600_000;
const WEEK_MS = 7 * 86_400_000;

export function claudeLimits(): ClaudeLimits {
	try {
		const v = JSON.parse(getSetting('usage.claudeLimits', '{}')) as Partial<ClaudeLimits>;
		const ok = (n: unknown) => (typeof n === 'number' && n > 0 && n < 100_000 ? n : null);
		return { session: ok(v.session), week: ok(v.week) };
	} catch {
		return { session: null, week: null };
	}
}

export function saveClaudeLimits(l: Partial<ClaudeLimits>) {
	const cur = claudeLimits();
	for (const k of ['session', 'week'] as const) {
		if (l[k] === undefined) continue;
		const n = l[k] === null ? null : Number(l[k]);
		if (n !== null && (!Number.isFinite(n) || n <= 0 || n >= 100_000)) throw new Error('Límite no válido');
		cur[k] = n;
	}
	setSetting('usage.claudeLimits', JSON.stringify(cur));
}

// ---- Lo gastado de verdad ----
// Claude Code lo dice en cada respuesta (de toda tu cuenta). Con esto sobra calibrar.
export function saveRealLimits(info: unknown) {
	const l = parseLimits(info, Date.now());
	if (l) setSetting('usage.claudeReal', JSON.stringify(l));
}
export function realLimits(): RealLimits | null {
	try {
		return JSON.parse(getSetting('usage.claudeReal', 'null')) as RealLimits | null;
	} catch {
		return null;
	}
}
/** Cómo vas de suscripción: 'bien', 'justo' o 'agotado' */
export const claudePressure = () => pressure(realLimits(), Date.now());

// ---- Cuándo se reinician las ventanas ----
// La sesión de 5 h empieza con el primer mensaje de TODA tu cuenta (claude.ai, el móvil, Claude
// Code…), no solo del dashboard, y la semana se reinicia a una hora fija. Si no se sabe, se
// adivina con lo del dashboard (y sale mal en cuanto usas Claude en otro sitio); por eso se
// puede apuntar lo que dice claude.ai › Ajustes › Uso: «se restablece a las 12:10» y «el jue a las 9:00».
export type ClaudeAnchors = { sessionReset: number | null; weekReset: number | null };

export function claudeAnchors(): ClaudeAnchors {
	try {
		const v = JSON.parse(getSetting('usage.claudeAnchors', '{}')) as Partial<ClaudeAnchors>;
		const ok = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) && n > 1.6e12 ? n : null);
		return { sessionReset: ok(v.sessionReset), weekReset: ok(v.weekReset) };
	} catch {
		return { sessionReset: null, weekReset: null };
	}
}

function saveClaudeAnchors(a: Partial<ClaudeAnchors>) {
	setSetting('usage.claudeAnchors', JSON.stringify({ ...claudeAnchors(), ...a }));
}

const HHMM = /^([01]?\d|2[0-3]):([0-5]\d)$/;

/** «12:10» → la próxima vez que sean las 12:10 (tiene que ser dentro de las próximas 5 h). */
export function sessionResetAt(hhmm: string, now = Date.now()): number {
	const m = hhmm.trim().match(HHMM);
	if (!m) throw new Error('La hora de la sesión tiene que ser HH:MM');
	const t = `${m[1].padStart(2, '0')}:${m[2]}`;
	let at = localToDate(localParts(new Date(now)).date, t).getTime();
	if (at < now - 60_000) at = localToDate(addDays(localParts(new Date(now)).date, 1), t).getTime();
	if (at > now + SESSION_MS + 60_000) throw new Error('La sesión se reinicia como mucho dentro de 5 horas: mira la hora en claude.ai › Ajustes › Uso');
	return at;
}

/** Día de la semana (1 = lunes … 7 = domingo) y hora → la próxima vez (dentro de 7 días). */
export function weekResetAt(day: number, hhmm: string, now = Date.now()): number {
	const m = hhmm.trim().match(HHMM);
	if (!m || !(day >= 1 && day <= 7)) throw new Error('Pon el día y la hora en que se reinicia la semana');
	const t = `${m[1].padStart(2, '0')}:${m[2]}`;
	const today = localParts(new Date(now)).date;
	const dow = ((new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;
	let at = localToDate(addDays(today, (day - dow + 7) % 7), t).getTime();
	if (at < now - 60_000) at = localToDate(addDays(today, ((day - dow + 7) % 7) + 7), t).getTime();
	return at;
}

/** Lo gastado (equivalente API) por la suscripción en la sesión actual y en la semana. */
export function claudeWindows(now = Date.now()) {
	const anchors = claudeAnchors();
	// La semana: con la hora de reinicio de claude.ai, la semana de verdad; si no, los últimos 7 días
	let weekStart = now - WEEK_MS;
	let weekEnd: number | null = null;
	if (anchors.weekReset) {
		const k = Math.floor((now - anchors.weekReset) / WEEK_MS);
		weekStart = anchors.weekReset + k * WEEK_MS;
		weekEnd = weekStart + WEEK_MS;
	}
	const rows = db
		.prepare("SELECT at, cost_usd, input_tokens + output_tokens + cache_read + cache_write AS tokens FROM usage_events WHERE service = 'claude' AND subscription = 1 AND at >= ? ORDER BY at")
		.all(Math.min(weekStart, now - WEEK_MS - SESSION_MS)) as { at: number; cost_usd: number | null; tokens: number }[];
	// Sesiones: empieza una con el primer mensaje y dura 5 h; lo que llega después abre otra.
	// Si sabes a qué hora se reinicia la de ahora (claude.ai), manda eso; y después de esa hora,
	// la siguiente empieza con lo primero que haga el dashboard.
	let start: number | null = null;
	const R = anchors.sessionReset;
	if (R && now < R) start = R - SESSION_MS;
	else for (const r of rows) if ((!R || r.at >= R) && (start === null || r.at >= start + SESSION_MS)) start = r.at;
	const active = start !== null && now < start + SESSION_MS;
	const inSession = active ? rows.filter((r) => r.at >= start!) : [];
	const inWeek = rows.filter((r) => r.at >= weekStart);
	const sum = (l: typeof rows) => ({ cost: l.reduce((a, r) => a + (r.cost_usd ?? 0), 0), tokens: l.reduce((a, r) => a + r.tokens, 0), uses: l.length });
	const limits = claudeLimits();
	const pct = (v: number, lim: number | null) => (lim ? Math.round((v / lim) * 1000) / 10 : null);
	const session = { ...sum(inSession), start: active ? start : null, end: active ? start! + SESSION_MS : null };
	const week = { ...sum(inWeek), start: anchors.weekReset ? weekStart : null, end: weekEnd };
	const l = realLimits();
	const real = l && { session: alive(l.session, now), week: alive(l.week, now), at: l.at, pressure: pressure(l, now) };
	return {
		real: real && (real.session || real.week) ? real : null,
		session: { ...session, pct: pct(session.cost, limits.session), known: !!(R && now < R) },
		week: { ...week, pct: pct(week.cost, limits.week) },
		limits
	};
}

/** Calibrar: con el % que marca claude.ai ahora mismo, el límite es lo gastado / ese %. */
export function calibrateClaude(sessionPct?: number | null, weekPct?: number | null, reset: { session?: string | null; weekDay?: number | null; weekTime?: string | null } = {}) {
	// Primero cuándo se reinician (así lo gastado en la sesión y en la semana sale bien)
	const a: Partial<ClaudeAnchors> = {};
	if (reset.session) a.sessionReset = sessionResetAt(reset.session);
	if (reset.weekDay && reset.weekTime) a.weekReset = weekResetAt(reset.weekDay, reset.weekTime);
	if (Object.keys(a).length) saveClaudeAnchors(a);
	if (sessionPct == null && weekPct == null) return claudeWindows();
	const w = claudeWindows();
	const next: Partial<ClaudeLimits> = {};
	if (sessionPct != null) {
		if (!(sessionPct > 0 && sessionPct <= 100)) throw new Error('El % de la sesión tiene que estar entre 1 y 100');
		if (w.session.cost <= 0) throw new Error('El dashboard no ha usado Claude en esta sesión: calibra cuando lo haya usado');
		next.session = w.session.cost / (sessionPct / 100);
	}
	if (weekPct != null) {
		if (!(weekPct > 0 && weekPct <= 100)) throw new Error('El % de la semana tiene que estar entre 1 y 100');
		if (w.week.cost <= 0) throw new Error('El dashboard no ha usado Claude esta semana');
		next.week = w.week.cost / (weekPct / 100);
	}
	saveClaudeLimits(next);
	return claudeWindows();
}
