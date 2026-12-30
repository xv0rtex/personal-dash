// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Entreno: junta el gym (openGym) y correr (run.ts) en una sola semana. Lo ven la pestaña, Hoy y TARS.
import { db } from './db';
import { habitViews, type HabitView } from './habits';
import { mondayOf } from './run-rules';
import { runHabitId, runView, type RunView } from './run';
import { config, integrations } from './config';
import { catalogue, gymHabit, named, routineWeek, theirWeek } from './gym';
import { isLegDay, legsBeforeLong, routinesFor, setsOf, statsOf, volumeOf, weekDiff, type Done } from './gym-rules';
import { change, describe, type Exercise } from './training-rules';
import { addDays, DAY_NAMES, localParts, weekdayOf } from '#lib/time.ts';

type Row = { id: string; date: string; name: string; minutes: number | null; exercises: string; records: string; unit: string };

/** Todos los entrenos de fuerza, del último al primero, con los nombres en español y su músculo */
function allWorkouts(): Done[] {
	const known = catalogue();
	return (db.prepare('SELECT * FROM workouts ORDER BY date DESC, created_at DESC').all() as Row[]).map((r) => ({ ...r, exercises: named(JSON.parse(r.exercises) as Exercise[], known), records: JSON.parse(r.records) as string[] }));
}

/** Los últimos, con lo que ha cambiado cada ejercicio desde la vez anterior */
function lastWorkouts(rows: Done[], limit: number) {
	return rows.slice(0, limit).map((w, i) => ({
		id: w.id,
		date: w.date,
		name: w.name,
		minutes: w.minutes,
		sets: setsOf(w),
		kg: Math.round(volumeOf(w)),
		exercises: w.exercises.map((e) => {
			const before = rows.slice(i + 1).find((x) => x.unit === w.unit && x.exercises.some((y) => y.id === e.id))?.exercises.find((y) => y.id === e.id);
			return { name: e.name, sets: describe(e, w.unit), change: change(e, before, w.unit), record: w.records.includes(e.id) };
		})
	}));
}

export type GymDay = { state: 'done' | 'due' | 'optional' | 'missed'; start: string | null };

/** El gym de cada día de esa semana: lo hecho, lo reservado en el calendario o, si no hay nada, tus días */
function gymWeek(h: HabitView, monday: string, today: string): Map<string, GymDay> {
	const slots = db.prepare("SELECT date, start FROM habit_slots WHERE habit_id = ? AND status = 'booked' AND date BETWEEN ? AND ?").all(h.id, monday, addDays(monday, 6)) as { date: string; start: string }[];
	const out = new Map<string, GymDay>();
	const met = !!h.weekly && h.weekDone >= h.weekly;
	for (let i = 0; i < 7; i++) {
		const date = addDays(monday, i);
		const slot = slots.find((s) => s.date === date);
		if (h.history.find((c) => c.date === date)?.done) out.set(date, { state: 'done', start: null });
		else if (slot) out.set(date, { state: 'due', start: slot.start });
		else if (h.days[i] === '1' && !slots.length && !(met && date >= today)) out.set(date, { state: date < today ? 'missed' : 'due', start: null });
		else if (h.days[i] === '2' && date >= today) out.set(date, { state: 'optional', start: null });
	}
	return out;
}

export type TrainDay = { date: string; today: boolean; past: boolean; run: { title: string; done: boolean; long: boolean } | null; gym: (GymDay & { routine: string | null }) | null };

function daysOf(run: RunView | null, gym: HabitView | null, rows: Done[], plan: string[] | null, today: string): TrainDay[] {
	const monday = mondayOf(today);
	const g = gym ? gymWeek(gym, monday, today) : new Map<string, GymDay>();
	const w = run?.weeks.find((x) => x.monday === monday);
	const extra = run?.runs ?? [];
	// Las primeras semanas aún no hay salida larga como tal: cuenta el día que tiene en el plan
	const isLong = (kind: string, date: string) => kind === 'larga' || kind === 'carrera' || weekdayOf(date) === run?.cfg.long;
	const dates = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
	const routines = routinesFor(plan ?? Array(7).fill(''), dates.map((d) => ({ gym: g.get(d)?.state ?? null, did: rows.filter((r) => r.date === d).map((r) => r.name) })));
	return Array.from({ length: 7 }, (_, i) => {
		const date = dates[i];
		const day = g.get(date);
		const done = w?.sessions.find((x) => x.run?.date === date);
		const due = w?.sessions.find((x) => !x.run && x.date === date);
		const loose = !done && extra.some((r) => r.date === date);
		return { date, today: date === today, past: date < today, run: done ? { title: done.title, done: true, long: isLong(done.kind, date) } : loose ? { title: 'Carrera', done: true, long: false } : due ? { title: due.title, done: false, long: isLong(due.kind, date) } : null, gym: day ? { ...day, routine: routines[i] } : null };
	});
}

/** La creatina va cada día, entrenes o no: es un hábito normal que además se marca desde Entreno */
function creatine(all: HabitView[]) {
	const h = all.find((x) => /creatina/i.test(x.name));
	if (!h) return null;
	const past = h.history.filter((c) => !c.future);
	return { id: h.id, done: h.doneToday, streak: h.streak, week: h.week.map((d) => ({ date: d.date, done: d.done })), month: past.slice(-30).filter((c) => c.done).length };
}

/** Pierna la víspera de la tirada larga: se dice, con lo que se puede hacer */
function legWarning(days: TrainDay[]): string | null {
	const open = (d: TrainDay) => !d.past && (d.gym?.state === 'due' || d.gym?.state === 'optional');
	const i = legsBeforeLong(days.map((d) => d.gym?.routine ?? null), days.map(open), days.map((d) => !!d.run?.long && !d.run.done));
	if (i < 0) return null;
	const other = days.find((d) => open(d) && d !== days[i] && d.gym!.routine && !isLegDay(d.gym!.routine));
	const name = (d: TrainDay) => DAY_NAMES[weekdayOf(d.date)].toLowerCase();
	return `El ${name(days[i])} te queda pierna y al día siguiente tienes la tirada larga. ${other ? `Cámbiala por «${other.gym!.routine}», la del ${name(other)}.` : 'Hazla antes o déjala para después.'}`;
}

export function trainingView() {
	const today = localParts().date;
	const run = runView();
	const all = habitViews();
	const gym = gymHabit(all, runHabitId());
	const rows = allWorkouts();
	const plan = routineWeek();
	const days = daysOf(run, gym, rows, plan, today);
	return {
		today,
		run,
		gym: gym && { id: gym.id, name: gym.name, weekDone: gym.weekDone, weekly: gym.weekly, streak: gym.streak, source: gym.source },
		days,
		plan,
		legs: legWarning(days),
		creatine: creatine(all),
		rows
	};
}
export type TrainingView = ReturnType<typeof trainingView>;

/** Lo justo para Hoy. null si no hay ni plan de correr ni entrenos: no se enseña nada */
export function trainToday() {
	const v = trainingView();
	const r = v.run && !v.run.ended ? v.run : null;
	if (!r && !(v.gym && v.rows.length)) return null;
	return { days: v.days, next: r?.next ?? null, paused: !!r?.paused, advice: r?.advice ?? null, legs: v.legs, gym: v.gym };
}
/** La rutina del gym de un día, para los avisos de la noche antes y de la mañana */
export function routineOn(habit: number, date: string): string | null {
	const v = trainingView();
	if (v.gym?.id !== habit) return null;
	return v.days.find((d) => d.date === date)?.gym?.routine ?? (date > v.days[6].date ? v.plan?.[weekdayOf(date)] || null : null);
}

/** Lo de la pestaña: además, las estadísticas y si su openGym va con el mismo reparto */
export function trainingPage() {
	const { rows, ...v } = trainingView();
	const theirs = integrations.opengym() ? theirWeek() : null;
	return {
		...v,
		workouts: lastWorkouts(rows, 12),
		stats: rows.length ? statsOf(rows, v.today) : null,
		routines: [...new Set([...(theirs?.routines ?? []), ...rows.slice(0, 40).map((r) => r.name)])].slice(0, 20),
		/** Los días en que su plan semanal de openGym dice otra cosa */
		diff: v.plan && theirs?.week.some(Boolean) ? weekDiff(v.plan, theirs.week) : [],
		history: integrations.opengym() || config.demo
	};
}

export type TrainToday = NonNullable<ReturnType<typeof trainToday>>;

const when = (d: string, today: string) => (d === today ? 'hoy' : d === addDays(today, 1) ? 'mañana' : d);

/**
 * Una línea para el resumen del día y las propuestas de TARS. `booked`: hoy tiene una carrera en el
 * calendario, a esa hora ('' = sin hora), aunque el plan la tenga otro día.
 */
export function trainingLine(booked?: string): string {
	const v = trainToday();
	if (!v) return '';
	const t = v.days.find((d) => d.today)!;
	const out: string[] = [];
	const moved = booked !== undefined && !t.run && !!v.next && !v.paused;
	// «8 × 1 min» a secas lo lee como ocho minutos seguidos: van también los tramos, dichos
	const what = (title: string) => (v.next && v.next.title === title && v.next.timed ? `${title} (${v.next.steps.join('; ')})` : title);
	if (moved) out.push(`hoy corre${booked ? ` a las ${booked}` : ''}, que lo ha puesto en su calendario: ${what(v.next!.title)}, unos ${v.next!.minutes} min en total`);
	if (t.run) out.push(t.run.done ? 'hoy ya ha corrido' : `hoy toca correr: ${what(t.run.title)}${v.next ? `, unos ${v.next.minutes} min con el calentamiento` : ''}`);
	if (t.gym) out.push(t.gym.state === 'done' ? `hoy ya ha hecho gym${t.gym.routine ? ` (${t.gym.routine})` : ''}` : t.gym.state === 'optional' ? `el gym de hoy es opcional${t.gym.routine ? ` (${t.gym.routine})` : ''}` : `hoy toca gym${t.gym.routine ? `, ${t.gym.routine}` : ''}${t.gym.start ? ` a las ${t.gym.start}` : ''}`);
	if (!t.run && !t.gym && !moved) out.push('hoy descansa, y descansar es parte del plan');
	if (v.paused) out.push('el plan de correr está en pausa a propósito: no se lo eches en cara');
	else if (!moved && v.next && v.next.date !== v.days.find((d) => d.today)!.date) out.push(`la próxima carrera, ${when(v.next.date, t.date)}: ${what(v.next.title)}`);
	return `Entreno: ${out.join('; ')}.${v.legs ? ` Ojo: ${v.legs}` : ''}${v.advice ? ` Consejo: ${v.advice.title}. ${v.advice.text}` : ''} No le propongas correr más de lo que marca el plan.`;
}

/** Todo lo que necesita para hacer de entrenador, sin las 40 semanas del plan */
export function trainingForClaude() {
	const v = trainingView();
	const r = v.run;
	const st = v.rows.length ? statsOf(v.rows, v.today) : null;
	return {
		esta_semana: v.days.map((d) => ({ dia: `${['lun', 'mar', 'mié', 'jue', 'vie', 'sáb', 'dom'][weekdayOf(d.date)]} ${d.date}`, correr: d.run && `${d.run.title}${d.run.done ? ' (hecha)' : ''}`, gym: d.gym && `${{ done: 'hecho', due: `toca${d.gym.start ? ` a las ${d.gym.start}` : ''}`, optional: 'opcional', missed: 'no consta' }[d.gym.state]}${d.gym.routine ? `: ${d.gym.routine}` : ''}` })),
		reparto_del_gym: v.plan && v.plan.map((x, i) => (x ? `${DAY_NAMES[i]}: ${x}` : '')).filter(Boolean),
		aviso: v.legs,
		creatina: v.creatine && { hoy: v.creatine.done ? 'tomada' : 'sin tomar', ultimos_30_dias: v.creatine.month },
		gym: v.gym && { esta_semana: v.gym.weekDone, meta: v.gym.weekly, semanas_seguidas: v.gym.streak },
		ultimos_entrenos_de_fuerza: lastWorkouts(v.rows, 4).map((w) => ({ dia: w.date, nombre: w.name, minutos: w.minutes, ejercicios: w.exercises.slice(0, 12).map((e) => `${e.name}: ${e.sets}${e.change ? ` (${e.change.text})` : ''}${e.record ? ' récord' : ''}`) })),
		fuerza_ultimas_4_semanas: st && { ...st.recent, las_4_de_antes: st.before, series_por_musculo: Object.fromEntries(st.muscles.map((m) => [m.group, m.sets])) },
		progreso_por_ejercicio_en_12_semanas: st?.progress.map((x) => `${x.name}: ${x.kind === 'rm' ? '1RM estimado' : x.kind === 'kg' ? 'más peso' : x.kind === 'reps' ? 'mejor serie en repeticiones' : 'mejor serie en segundos'} ${x.points[0].value} → ${x.points.at(-1)!.value}${x.kind === 'rm' || x.kind === 'kg' ? ` ${x.unit}` : ''}`),
		correr: r
			? {
					objetivo: `media maratón${r.cfg.raceName ? ` (${r.cfg.raceName})` : ''}, ${r.cfg.race ?? `sin carrera elegida; el plan acaba el ${r.finish}`}`,
					semana: `${r.current + 1} de ${r.weeks.length}, ${r.weeks[r.current].phase}`,
					en_pausa: !!r.paused,
					siguiente: r.next && { dia: r.next.date, que: r.next.title, pasos: r.next.steps, minutos: r.next.minutes },
					metas: r.goals.map((g) => `${g.label}: ${g.done ? 'hecho' : g.date}`),
					semanas_que_faltan_para_llegar_a_la_carrera: r.short,
					consejo: r.advice && `${r.advice.title}. ${r.advice.text}`,
					ultimas: r.runs.slice(0, 6).map((x) => ({ dia: x.date, km: x.km, minutos: x.minutes, sensacion: x.feel }))
				}
			: 'Aún no ha creado el plan (se crea en Entreno)'
	};
}
