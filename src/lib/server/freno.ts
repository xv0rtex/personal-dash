// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Freno al scroll: un atajo del iPhone avisa al abrir Instagram (o la app que sea); aquí se cuenta
// y se decide si preguntar y qué proponer en su lugar.
import { db, getSetting, setSetting } from './db';
import { feature } from './features';
import { habitViews } from './habits';
import { todoLists } from './reminders';
import { runHabitId } from './run';
import { trainToday } from './training';
import { listProjects } from './projects';
import { APPS, average, decide, gymIdea, habitIdea, ownIdea, pickIdea, projectIdea, question, runIdea, todoIdea, type Answer, type AppId, type Idea } from './freno-rules';
import { addDays, localParts, localToDate, minutesToHHMM } from '#lib/time.ts';

export const GRACES = [5, 10, 15, 30] as const;
// Las tres que venían de serie eran demasiado genéricas: si siguen guardadas, no salen
const OLD_IDEAS = ['leer 2 páginas', 'ver esa peli que tienes pendiente', '10 minutos de un curso'];

export type FrenoSettings = { ask: boolean; grace: number; ideas: string[] };

export function frenoSettings(): FrenoSettings {
	const grace = Number(getSetting('freno.grace', '10'));
	let ideas: string[] = [];
	try {
		const v = JSON.parse(getSetting('freno.ideas', 'null'));
		if (Array.isArray(v)) ideas = v.map(String).filter((x) => !OLD_IDEAS.includes(x));
	} catch {
		/* ninguna */
	}
	return { ask: getSetting('freno.ask', '1') === '1', grace: (GRACES as readonly number[]).includes(grace) ? grace : 10, ideas };
}

export function saveFreno(s: Partial<Record<keyof FrenoSettings, unknown>>) {
	if (typeof s.ask === 'boolean') setSetting('freno.ask', s.ask ? '1' : '0');
	if ((GRACES as readonly unknown[]).includes(s.grace)) setSetting('freno.grace', String(s.grace));
	if (Array.isArray(s.ideas)) {
		const list = [...new Set(s.ideas.map((x) => String(x).trim().slice(0, 80)).filter(Boolean))].slice(0, 20);
		setSetting('freno.ideas', JSON.stringify(list));
	}
}

type Row = { id: number; at: number; answer: Answer; answered_at: number | null };
const lastVisit = (app: AppId) => db.prepare('SELECT id, at, answer, answered_at FROM app_opens WHERE app = ? ORDER BY id DESC LIMIT 1').get(app) as Row | undefined;
const startOf = (date: string) => localToDate(date, '00:00').getTime();

/** Lo que se te puede proponer ahora, de lo más concreto a lo que menos */
function ideasNow(mine: string[], today: string, hhmm: string): Idea[] {
	const out: (Idea | null)[] = [];
	if (feature('habitos')) {
		// El entreno se dice con su hora y su sesión, no como un hábito más
		const t = trainToday();
		const day = t?.days.find((d) => d.today);
		if (day?.gym?.state === 'due') out.push(gymIdea(day.gym.start, hhmm));
		if (day?.run && !day.run.done && !t?.paused) out.push(runIdea(day.run.title));
		const said = t ? [t.gym?.id, runHabitId()] : [];
		// Los pasos y el sueño los apunta el iPhone: no se hacen en un rato
		for (const h of habitViews()) if (h.scheduledToday && !h.doneToday && h.source !== 'health' && !said.includes(h.id) && !/sueño|dormir|creatina/i.test(h.name)) out.push(habitIdea(h, hhmm));
	}
	if (feature('recordatorios')) {
		const due = todoLists().flatMap((l) => l.items).filter((i) => i.status === 'needs_action' && i.due && (i.due.length > 10 ? i.due.slice(0, 16) <= `${today}T${hhmm}` : i.due <= today));
		for (const i of due.slice(0, 3)) out.push(todoIdea(i.uid, i.summary));
	}
	if (feature('proyectos')) for (const p of listProjects().filter((x) => x.status === 'progress' && x.area !== 'trabajo' && x.next_step).slice(0, 3)) out.push(projectIdea(p.id, p.title, p.next_step!));
	out.push(...mine.map(ownIdea));
	return out.filter((x) => x !== null);
}

function propose(mine: string[], now: number): Idea {
	const p = localParts(new Date(now));
	const hhmm = minutesToHHMM(p.hour * 60 + p.minute);
	const recent = (db.prepare('SELECT idea FROM app_opens WHERE idea IS NOT NULL ORDER BY id DESC LIMIT 30').all() as { idea: string }[]).map((r) => r.idea);
	return pickIdea(ideasNow(mine, p.date, hhmm), recent, hhmm);
}
const openedToday = (app: AppId, now: number) => (db.prepare('SELECT COUNT(*) AS n FROM app_opens WHERE app = ? AND at >= ?').get(app, startOf(localParts(new Date(now)).date)) as { n: number }).n;

/** Lo que te diría si abrieras Instagram ahora (para Ajustes): no cuenta */
export const preview = (now = Date.now()): string => question('instagram', openedToday('instagram', now) + 1, propose(frenoSettings().ideas, now));

/** Acabas de abrir la app. Con `preguntar`, el atajo enseña el menú; sin él, te deja pasar. */
export function opened(app: AppId, now = Date.now()): { ok: true; preguntar?: string } {
	const s = frenoSettings();
	const last = lastVisit(app);
	const d = decide(last, now, s.grace);
	if (d === 'sigue') return { ok: true };
	let id = last?.id ?? 0;
	if (d === 'nueva') id = Number(db.prepare('INSERT INTO app_opens (app, at) VALUES (?,?)').run(app, now).lastInsertRowid);
	if (!s.ask) return { ok: true };
	const idea = propose(s.ideas, now);
	db.prepare('UPDATE app_opens SET idea = ? WHERE id = ?').run(idea.key, id);
	return { ok: true, preguntar: question(app, openedToday(app, now), idea) };
}

/** Lo que eliges en el menú. Vale para la última apertura, si aún no estaba contestada. */
export function answered(app: AppId, answer: 'sigo' | 'dejo', now = Date.now()): { ok: true } {
	const last = lastVisit(app);
	if (last && !last.answer && now - last.at < 30 * 60_000) db.prepare('UPDATE app_opens SET answer = ?, answered_at = ? WHERE id = ?').run(answer, now, last.id);
	return { ok: true };
}

export type FrenoDay = { date: string; n: number; left: number };
export type FrenoStats = { app: AppId; name: string; days: FrenoDay[]; today: FrenoDay; week: number | null; before: number | null; left: number; asked: number };

/** Las apps que has abierto en las dos últimas semanas, la que más primero */
export function frenoStats(now = Date.now()): FrenoStats[] {
	const today = localParts(new Date(now)).date;
	const from = addDays(today, -14);
	const rows = db.prepare('SELECT app, at, answer FROM app_opens WHERE at >= ?').all(startOf(from)) as { app: AppId; at: number; answer: Answer }[];
	const firsts = db.prepare('SELECT app, MIN(at) AS at FROM app_opens GROUP BY app').all() as { app: AppId; at: number }[];
	return firsts
		.map(({ app, at }) => {
			const mine = rows.filter((r) => r.app === app);
			const days = Array.from({ length: 15 }, (_, i): FrenoDay => ({ date: addDays(from, i), n: 0, left: 0 }));
			const by = new Map(days.map((d) => [d.date, d]));
			for (const r of mine) {
				const d = by.get(localParts(new Date(r.at)).date);
				if (!d) continue;
				d.n++;
				if (r.answer === 'dejo') d.left++;
			}
			const first = localParts(new Date(at)).date;
			return {
				app,
				name: APPS[app],
				days,
				today: days[14],
				// Días completos: hoy aún no ha acabado
				week: average(days.slice(7, 14), first),
				before: average(days.slice(0, 7), first),
				left: mine.filter((r) => r.answer === 'dejo').length,
				asked: mine.filter((r) => r.answer).length
			};
		})
		.filter((s) => s.days.some((d) => d.n))
		.sort((a, b) => b.days.reduce((x, d) => x + d.n, 0) - a.days.reduce((x, d) => x + d.n, 0));
}
