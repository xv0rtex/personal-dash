// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Llamada de buenos días: un atajo del iPhone pone tus alarmas y manda aquí la hora a la que
// Claude te tiene que llamar (permiso «Llamada de buenos días», scope calls).
//   POST   { time: "7:30" | "2026-11-08T07:30:00+01:00", date?: "2026-11-08", alarm?: "7:25", donde?: "casa" } → la programa (una por mañana)
//          donde: "casa" (lo manda el atajo cuando lo lanza la etiqueta NFC de tu cuarto) → te despierta el Echo, no una llamada.
//          La respuesta dice cuánto falta para la alarma (sin `alarm`, la de 5 minutos antes de la llamada).
//   GET    → la próxima
//   DELETE { date?: "2026-11-08" } → la quita (sin fecha, todas las pendientes)
import { readBody, v1, ApiError } from '#lib/server/api-v1.ts';
import { callsEnabled, cancelWake, morningCall, nextWake, scheduleWake, wakeTime } from '#lib/server/calls.ts';
import { forgetSleepGuess, goingToSleep } from '#lib/server/health.ts';
import { localParts, weekdayOf } from '#lib/time.ts';

const fmt = new Intl.DateTimeFormat('es-ES', { timeZone: process.env.TZ || 'Europe/Madrid', weekday: 'long', day: 'numeric', month: 'long' });
const hm = new Intl.DateTimeFormat('es-ES', { timeZone: process.env.TZ || 'Europe/Madrid', hour: '2-digit', minute: '2-digit' });

function when(at: number): string {
	const day = localParts(new Date(at)).date;
	const today = localParts().date;
	const tomorrow = localParts(new Date(Date.now() + 86_400_000)).date;
	return day === today ? `hoy a las ${hm.format(at)}` : day === tomorrow ? `mañana a las ${hm.format(at)}` : `el ${fmt.format(at).replace(',', '')} a las ${hm.format(at)}`;
}

/** «7 h 25 min», «45 min» */
function span(ms: number): string {
	const min = Math.max(0, Math.floor(ms / 60_000));
	const h = Math.floor(min / 60);
	const m = min % 60;
	return h ? (m ? `${h} h ${m} min` : `${h} h`) : `${m} min`;
}

export const GET = v1('calls', () => {
	const c = nextWake();
	return { wake: c ? { id: c.id, at: new Date(c.at).toISOString(), when: when(c.at) } : null, message: c ? `Te llamo ${when(c.at)}.` : 'No hay despertador programado.' };
});

export const POST = v1('calls', async ({ request }) => {
	if (!callsEnabled()) throw new ApiError(400, 'Las llamadas no están configuradas (VOICE_URL y VOICE_SECRET)');
	const b = await readBody(request);
	let at: Date;
	try {
		at = wakeTime(b.time ?? b.at, b.date);
	} catch (e) {
		throw new ApiError(400, e instanceof Error ? e.message : String(e));
	}
	let r;
	try {
		// Con la etiqueta NFC de tu cuarto el atajo manda que estás en casa: te despierta el Echo
		const home = b.casa === true || /^(casa|en casa|home|s[ií]|true|1)$/i.test(String(b.donde ?? b.casa ?? '').trim());
		r = scheduleWake(at, home ? 'altavoz' : null);
	} catch (e) {
		throw new ApiError(400, e instanceof Error ? e.message : String(e));
	}
	const m = morningCall();
	const day = localParts(at).date;
	const skipsMorning = m.enabled && m.days.includes(weekdayOf(day));
	// La alarma: la que mande el atajo o, si no, 5 minutos antes de la llamada
	let alarmAt = r.call.at - 5 * 60_000;
	if (b.alarm) {
		try {
			const a = wakeTime(b.alarm, b.date).getTime();
			// Una alarma «7:30» con la llamada a las 7:35 es de ese mismo día, no de mañana
			if (a <= r.call.at && r.call.at - a < 12 * 3_600_000) alarmAt = a;
			else if (a - 86_400_000 <= r.call.at && r.call.at - (a - 86_400_000) < 12 * 3_600_000) alarmAt = a - 86_400_000;
		} catch {
			/* se queda la de 5 minutos antes */
		}
	}
	goingToSleep(alarmAt);
	const falta = span(alarmAt - Date.now());
	// Si duermes en casa, no te llama: te lo cuenta el Echo de tu cuarto
	const { wakeMode } = await import('#lib/server/wake-speaker.ts');
	const mode = wakeMode(r.call);
	const home = mode.mode === 'speaker';
	const noEcho = r.call.via === 'altavoz' && !home ? ` (Aunque estás en casa: ${mode.why}.)` : '';
	return {
		ok: true,
		wake: { id: r.call.id, at: new Date(r.call.at).toISOString(), when: when(r.call.at) },
		alarm: { at: new Date(alarmAt).toISOString(), in: falta },
		via: home ? 'altavoz' : 'llamada',
		replaced: r.replaced,
		message:
			`La alarma suena dentro de ${falta} (a las ${hm.format(alarmAt)}). ${home ? `Te cuento el día por el altavoz ${when(r.call.at)}` : `Te llamo ${when(r.call.at)}`}.` +
			`${noEcho}${r.replaced ? ' (He quitado la que había.)' : ''}${skipsMorning ? ' (Ese día manda esta, no la de hora fija.)' : ''}`
	};
});

export const DELETE = v1('calls', async ({ request }) => {
	const b = await readBody(request).catch(() => ({}) as Record<string, unknown>);
	const date = typeof b.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(b.date) ? b.date : undefined;
	const n = cancelWake(date);
	if (n) forgetSleepGuess();
	return { ok: true, cancelled: n, message: n ? 'Vale, no te llamo.' : 'No había ningún despertador.' };
});
