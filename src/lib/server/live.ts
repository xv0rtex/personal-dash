// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Pantalla bloqueada del iPhone: una sola Live Activity a la vez, que se quita sola al acabar.
// Lo que hay puesto y lo que falta por quitar se guarda: si Home Assistant no contesta o el
// servidor se reinicia, el planificador lo arregla en la siguiente ronda.
import { config, integrations } from './config';
import { getSetting, setSetting } from './db';
import { haVersion, rawNotify } from './integrations/homeassistant';
import { atLeast, clearPayload, LIVE_MAX, livePayload, MIN_HA, type Live, type LiveKind } from './live-rules';
import { hhmm } from '#lib/time.ts';

type State = { now: Live | null; closing: { tag: string; until: number }[] };
const KEY = 'live.state';
const MAX_TRIES = 5;

function read(): State {
	try {
		const s = JSON.parse(getSetting(KEY, 'null')) as State | null;
		if (s) return s;
	} catch {
		/* vacío */
	}
	return { now: null, closing: [] };
}
const write = (s: State) => setSetting(KEY, JSON.stringify(s));

export const liveOn = (kind: 'foco' | 'entreno') => integrations.haNotify() && getSetting(`live.${kind}`, '1') === '1';
export const currentLive = () => read().now;

export function setLive(kind: 'foco' | 'entreno', on: boolean) {
	setSetting(`live.${kind}`, on ? '1' : '0');
	if (!on) closeLive(kind);
}

/** Cambia el estado al momento y manda lo pendiente en segundo plano: nadie espera a Home Assistant */
function change(fn: (s: State) => void) {
	const s = read();
	fn(s);
	write(s);
	void sweepLive();
}

function drop(s: State) {
	if (s.now?.tries) s.closing.push({ tag: s.now.tag, until: Date.now() + LIVE_MAX });
	s.now = null;
}

/** Pone una. Si había otra, la sustituye; con el mismo `tag`, la actualiza */
export function showLive(l: Omit<Live, 'sent' | 'tries'>) {
	if (!integrations.haNotify() || (l.kind !== 'prueba' && !liveOn(l.kind))) return;
	change((s) => {
		const same = s.now?.tag === l.tag;
		if (!same) drop(s);
		s.now = { ...l, sent: false, tries: same ? Math.min(s.now!.tries, 1) : 0 };
	});
}

export function closeLive(kind: LiveKind) {
	if (read().now?.kind === kind) change(drop);
}

let queue: Promise<void> = Promise.resolve();
let timer: NodeJS.Timeout | undefined;

/** Quita la que ha acabado y manda lo que falte. Una cosa detrás de otra, para que no se crucen */
export function sweepLive(): Promise<void> {
	queue = queue.then(flush).catch((e) => console.error('[pantalla bloqueada]', e instanceof Error ? e.message : e));
	return queue;
}

async function flush() {
	if (!integrations.haNotify()) return;
	const s = read();
	if (s.now && s.now.endsAt <= Date.now()) {
		drop(s);
		write(s);
	}
	clearTimeout(timer);
	if (s.now) timer = setTimeout(() => void sweepLive(), Math.min(s.now.endsAt - Date.now(), LIVE_MAX) + 100);

	for (const c of s.closing) {
		if (c.until > Date.now()) await rawNotify(clearPayload(c.tag));
		// Se lee otra vez: mientras contestaba puede haber cambiado
		const cur = read();
		write({ ...cur, closing: cur.closing.filter((x) => x.tag !== c.tag) });
	}

	const l = read().now;
	if (!l || l.sent || l.tries >= MAX_TRIES) return;
	const mark = (patch: Partial<Live>) => {
		const cur = read();
		if (cur.now?.tag === l.tag && cur.now.endsAt === l.endsAt) write({ ...cur, now: { ...cur.now, ...patch } });
	};
	// Antes de la 2026.7 llegaría como un aviso normal, y ese ya lo manda el dashboard
	if (!atLeast(await haVersion(), MIN_HA)) return mark({ sent: true });
	// Puede haber cambiado mientras se preguntaba la versión
	const cur = read().now;
	if (cur?.tag !== l.tag || cur.endsAt !== l.endsAt) return;
	mark({ tries: l.tries + 1 });
	const accent = /^#[0-9a-fA-F]{6}$/.test(getSetting('ui.accent')) ? getSetting('ui.accent') : '#D4F23C';
	await rawNotify(livePayload(l, hhmm(new Date(l.endsAt)), config.origin + (l.kind === 'entreno' ? '/entreno' : '/'), accent));
	mark({ sent: true });
}

/** Para Ajustes › Avisos: si se puede y, si no, qué falta */
export async function liveStatus() {
	const base = { foco: getSetting('live.foco', '1') === '1', entreno: getSetting('live.entreno', '1') === '1' };
	if (!integrations.haNotify()) return { ...base, state: 'off' as const, version: '' };
	try {
		const version = await haVersion();
		return { ...base, state: atLeast(version, MIN_HA) ? ('ok' as const) : ('old' as const), version };
	} catch {
		return { ...base, state: 'down' as const, version: '' };
	}
}

/** Una de dos minutos, para verla llegar. Espera la respuesta para poder decir qué ha pasado */
export async function testLive() {
	const st = await liveStatus();
	if (st.state === 'off') throw new Error('Falta HA_NOTIFY_SERVICE en el .env');
	if (st.state === 'down') throw new Error('Home Assistant no contesta');
	if (st.state === 'old') throw new Error(`Tu Home Assistant es el ${st.version} y hace falta el ${MIN_HA} o posterior`);
	const cur = currentLive();
	if (cur && cur.kind !== 'prueba') throw new Error('Ya tienes una en marcha. Prueba cuando acabe');
	const tag = `vida-prueba-${Date.now().toString(36)}`;
	showLive({ tag, kind: 'prueba', title: 'Prueba de Foco', endsAt: Date.now() + 2 * 60_000, icon: 'mdi:target' });
	await sweepLive();
	const l = currentLive();
	if (l?.tag === tag && !l.sent) throw new Error('Home Assistant no ha aceptado el envío. Mira su registro');
}
