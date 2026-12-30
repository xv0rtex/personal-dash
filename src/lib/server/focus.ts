// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Foco: eliges en qué te centras y cuánto. La cuenta atrás va a la pantalla bloqueada (live.ts), al
// acabar te avisa y el tiempo queda apuntado: aquí, en el hábito y en el diario del proyecto.
import { db } from './db';
import { feature } from './features';
import { getHabit, getLog, listHabits, setLog } from './habits';
import { closeLive, showLive } from './live';
import { send } from './notify';
import { addItem, getProject, listProjects, updateItem } from './projects';
import { canExtend, EXTRA, minutesDone, parseSubject, suggest, validLength } from './focus-rules';
import { addDays, formatDuration, localParts, localToDate, weekdayOf } from '#lib/time.ts';

type Row = { id: number; label: string; subject: string; planned: number; started_at: number; ends_at: number; ended_at: number | null; minutes: number };

const active = () => db.prepare('SELECT * FROM focus_sessions WHERE ended_at IS NULL ORDER BY id DESC LIMIT 1').get() as Row | undefined;
const since = (date: string, subject?: string) =>
	(db.prepare(`SELECT COALESCE(SUM(minutes), 0) AS n FROM focus_sessions WHERE started_at >= ?${subject ? ' AND subject = ?' : ''}`).get(localToDate(date, '00:00').getTime(), ...(subject ? [subject] : [])) as { n: number }).n;

export type FocusOption = { key: string; label: string; minutes: number };

/** En qué se puede: proyectos en marcha, hábitos de tiempo y lo último que hayas escrito */
function options(): FocusOption[] {
	const recent = db.prepare('SELECT subject, label, planned, MAX(started_at) AS at FROM focus_sessions GROUP BY subject ORDER BY at DESC LIMIT 30').all() as (Pick<Row, 'subject' | 'label' | 'planned'> & { at: number })[];
	const last = new Map(recent.map((r, i) => [r.subject, { minutes: r.planned, i }]));
	const out: FocusOption[] = [];
	const add = (key: string, label: string, goal: number | null = null) => out.push({ key, label, minutes: suggest(last.get(key)?.minutes ?? null, goal) });
	if (feature('proyectos')) for (const p of listProjects().filter((x) => x.status === 'progress').slice(0, 8)) add(`p:${p.id}`, p.title);
	if (feature('habitos'))
		// El sueño también es de tiempo, pero no es para centrarse
		for (const h of listHabits()) if (h.kind === 'time' && h.source !== 'health' && !/sueño|dormir/i.test(h.name)) add(`h:${h.id}`, h.name, h.goal);
	for (const r of recent.filter((x) => x.subject.startsWith('t:')).slice(0, 3)) add(r.subject, r.label);
	const rank = (o: FocusOption) => last.get(o.key)?.i ?? 99;
	return out.sort((a, b) => rank(a) - rank(b));
}

export function focusView() {
	const today = localParts().date;
	const a = active();
	return {
		now: Date.now(),
		active: a ? { id: a.id, label: a.label, started: a.started_at, ends: a.ends_at, more: canExtend(a) } : null,
		today: since(today),
		week: since(addDays(today, -weekdayOf(today))),
		options: options()
	};
}
export type FocusView = ReturnType<typeof focusView>;

const live = (r: Row) => showLive({ tag: `vida-foco-${r.id}-${r.started_at.toString(36)}`, kind: 'foco', title: `Foco: ${r.label}`, endsAt: r.ends_at, icon: 'mdi:target' });

export function startFocus(key: unknown, minutes: unknown) {
	const s = parseSubject(key);
	if (!s) throw new Error('Elige en qué te centras');
	if (!validLength(minutes)) throw new Error('De 5 minutos a 3 horas');
	const label = s.kind === 't' ? s.text : s.kind === 'p' ? getProject(s.id)?.title : getHabit(s.id)?.name;
	if (!label) throw new Error('Eso ya no existe');
	finishDue();
	if (active()) throw new Error('Ya tienes un foco en marcha');
	const now = Date.now();
	db.prepare('INSERT INTO focus_sessions (label, subject, planned, started_at, ends_at) VALUES (?,?,?,?,?)').run(label, s.kind === 't' ? `t:${s.text}` : `${s.kind}:${s.id}`, minutes, now, now + minutes * 60_000);
	live(active()!);
	arm();
}

export function extendFocus() {
	const a = active();
	if (!a || a.ends_at <= Date.now()) throw new Error('Ese foco ya ha acabado');
	if (!canExtend(a)) throw new Error('Tres horas seguidas es el máximo');
	db.prepare('UPDATE focus_sessions SET ends_at = ends_at + ? WHERE id = ?').run(EXTRA * 60_000, a.id);
	live(active()!);
	arm();
}

/** Lo cierra una sola vez y apunta el tiempo. Devuelve los minutos (0: demasiado corto, no se guarda) */
function finish(r: Row, at: number): number {
	const min = minutesDone(r, at);
	const mine = db.transaction(() => {
		if (!db.prepare('UPDATE focus_sessions SET ended_at = ?, minutes = ? WHERE id = ? AND ended_at IS NULL').run(Math.min(at, r.ends_at), min, r.id).changes) return false;
		if (!min) db.prepare('DELETE FROM focus_sessions WHERE id = ?').run(r.id);
		return true;
	})();
	if (!mine) return 0;
	closeLive('foco');
	if (min) credit(r, min);
	return min;
}

function credit(r: Row, min: number) {
	const s = parseSubject(r.subject);
	const date = localParts(new Date(r.started_at)).date;
	try {
		if (s?.kind === 'h' && getHabit(s.id)?.kind === 'time') setLog(s.id, date, (getLog(s.id, date) ?? 0) + min);
		if (s?.kind === 'p' && getProject(s.id)) {
			// Un apunte por día en su diario, con el total
			const start = localToDate(date, '00:00').getTime();
			const text = `Foco: ${formatDuration(since(date, r.subject))}`;
			const old = db.prepare("SELECT id FROM project_items WHERE project_id = ? AND kind = 'log' AND text LIKE 'Foco: %' AND created_at >= ? ORDER BY id DESC LIMIT 1").get(s.id, start) as { id: number } | undefined;
			if (old) updateItem(old.id, { text });
			else addItem(s.id, 'log', text);
		}
	} catch (e) {
		console.error('[foco]', e instanceof Error ? e.message : e);
	}
}

export function stopFocus(): number {
	const a = active();
	if (!a) throw new Error('No hay ningún foco en marcha');
	clearTimeout(timer);
	return finish(a, Date.now());
}

let timer: NodeJS.Timeout | undefined;
function arm() {
	clearTimeout(timer);
	const a = active();
	if (a) timer = setTimeout(finishDue, Math.max(0, a.ends_at - Date.now()) + 50);
}

/** Cierra el que ha llegado a su hora y avisa. También lo llama el planificador, por si hubo un reinicio */
export function finishDue(now = Date.now()) {
	const a = active();
	if (!a) return;
	if (a.ends_at > now) return arm();
	const min = finish(a, now);
	// Si el servidor ha estado parado, avisar a destiempo solo confunde
	if (!min || now - a.ends_at > 10 * 60_000) return;
	const total = since(localParts(new Date(now)).date);
	void send({
		kind: 'foco',
		title: 'Foco terminado',
		body: `${formatDuration(min)} de ${a.label}.${total > min ? ` Hoy llevas ${formatDuration(total)}.` : ''}`,
		timed: true,
		ttlMin: 15,
		path: '/'
	}).catch((e) => console.error('[foco]', e instanceof Error ? e.message : e));
}
