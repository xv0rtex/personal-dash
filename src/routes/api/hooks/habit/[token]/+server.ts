// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error, json } from '@sveltejs/kit';
import { habitByToken, setLog } from '#lib/server/habits.ts';
import { parseGymEvent } from '#lib/server/habit-rules.ts';
import { askFeel, importRun, runHabitId, watchEvent } from '#lib/server/run.ts';
import { learnExercises, mark, takeWorkout, whyNot } from '#lib/server/gym.ts';
import { runStarted, trainingEnded } from '#lib/server/training-live.ts';
import { setSetting } from '#lib/server/db.ts';
import { rateLimited } from '#lib/server/auth.ts';
import { isDate, clientIp } from '#lib/server/http.ts';
import { localParts } from '#lib/time.ts';

const ask = (date: string) => void askFeel(date).catch((e) => console.warn('[entreno] preguntar:', e instanceof Error ? e.message : e));

// Webhook público para que openGym, HA o un atajo de iOS marquen un hábito:
//   POST /api/hooks/habit/<token>   { "value": 1, "date": "2026-10-07" }   (ambos opcionales)
// openGym manda su propio sobre ({type, data}): solo cuenta un entreno terminado, el día en que lo hiciste.
// El de correr (Entreno) admite además { "km": 4.2, "minutes": 31 } y, desde el Apple Watch,
// { "evento": "inicio" } y { "evento": "fin" }: el tiempo es lo que pasa entre los dos.
export async function POST({ params, request, getClientAddress }) {
	if (rateLimited('hook:' + clientIp(getClientAddress, request), 30)) error(429, 'Demasiadas peticiones');
	const h = habitByToken(params.token);
	if (!h) error(404, 'No encontrado');
	let b: { value?: number; date?: string; km?: number; minutes?: number; evento?: string } = {};
	try {
		b = (await request.json()) ?? {};
	} catch {
		/* cuerpo vacío = marcar */
	}
	const runId = runHabitId();
	const today = localParts().date;
	const gym = parseGymEvent(b);
	if (gym) {
		const real = gym.type === 'workout.finished' && !gym.test;
		const day = gym.date ?? today;
		// La prueba («Send test event») y lo que no es un entreno terminado se contestan, pero no marcan nada
		if (!real) {
			setSetting(`habit.hook:${h.id}`, JSON.stringify({ at: Date.now(), test: gym.test, counted: false, minutes: gym.minutes }));
			return json({ ok: true, habit: h.name, ignored: gym.test ? 'prueba' : gym.type });
		}
		if (day === today) trainingEnded();
		// Venga por la URL que venga, la fuerza va al hábito del gym y la carrera al plan: basta con un webhook
		const took = takeWorkout(b, gym, day);
		if (took.isRun) ask(day);
		void learnExercises().catch((e) => console.warn('[opengym]', e instanceof Error ? e.message : e));
		const why = whyNot(h, gym, took.isRun, runId);
		setSetting(`habit.hook:${h.id}`, JSON.stringify({ at: Date.now(), test: false, counted: !why || !!took.gym, minutes: gym.minutes }));
		if (why) return json({ ok: true, habit: h.name, ignored: took.gym ? `apuntado en ${took.gym.name}` : why });
		return json({ ok: true, habit: h.name, date: day, value: mark(h, day, gym) });
	}
	if (h.id === runId && (b.evento === 'inicio' || b.evento === 'fin')) {
		const r = watchEvent(b.evento);
		if (b.evento === 'inicio') runStarted();
		else trainingEnded();
		if (r) ask(r.date);
		return json({ ok: true, habit: h.name, ...(r ? { date: r.date } : { ignored: b.evento === 'inicio' ? 'empezada' : 'demasiado corta' }) });
	}
	const date = isDate(b.date) ? b.date : today;
	const n = (v: unknown, max: number) => (typeof v === 'number' && v > 0 && v <= max ? Math.round(v * 100) / 100 : null);
	const [km, minutes] = [n(b.km, 100), n(b.minutes, 1000)];
	if (h.id === runId && date <= today && (km || minutes)) {
		importRun(date, km, minutes, 'webhook');
		ask(date);
		return json({ ok: true, habit: h.name, date, value: 1 });
	}
	const value = typeof b.value === 'number' ? b.value : h.kind === 'bool' ? 1 : (h.goal ?? 1);
	setLog(h.id, date, value);
	return json({ ok: true, habit: h.name, date, value });
}
