// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error, json } from '@sveltejs/kit';
import { body, errMsg } from '#lib/server/http.ts';
import { PLAN_LABEL, PLAN_REASON } from '#lib/server/week-plan.ts';
import { cancelCall, callsEnabled, morningCall, placeCallNow, recentCalls, saveMorningCall, saveVoiceModel, saveVoicePerHour, saveVoiceRecordDays, scheduleCall, upcomingCalls, voiceModel, voicePerHour, voiceRecordDays } from '#lib/server/calls.ts';

export function GET() {
	return json({ enabled: callsEnabled(), morning: morningCall(), upcoming: upcomingCalls(), recent: recentCalls() });
}

/** Guardar la llamada de buenos días */
export async function PUT({ request }) {
	const b = await body(request);
	try {
		// Dónde duermes: el despertador por el altavoz de casa o por llamada
		if (b.wake_home && typeof b.wake_home === 'object') {
			const { saveWakeHome } = await import('#lib/server/wake-speaker.ts');
			return json({ ok: true, home: saveWakeHome(b.wake_home as Record<string, unknown>) });
		}
		// Seguimiento de pendientes en las llamadas programadas
		if (b.followups && typeof b.followups === 'object') {
			const { saveFollowSettings, followSettings } = await import('#lib/server/followups.ts');
			saveFollowSettings(b.followups as Record<string, unknown>);
			return json({ ok: true, followups: followSettings() });
		}
		// Tope de llamadas salientes por hora (0 = sin tope, null = lo del .env)
		if (b.per_hour !== undefined) {
			saveVoicePerHour(b.per_hour);
			return json({ ok: true, per_hour: voicePerHour() });
		}
		// Cuántos días se guardan las grabaciones (0 = no grabar, -1 = siempre, null = lo del .env)
		if (b.record_days !== undefined) {
			saveVoiceRecordDays(b.record_days);
			return json({ ok: true, record_days: voiceRecordDays() });
		}
		// Solo el modelo de las llamadas
		if (b.model !== undefined && b.enabled === undefined) {
			saveVoiceModel(String(b.model));
			return json({ ok: true, model: voiceModel() });
		}
		saveMorningCall({ enabled: !!b.enabled, time: String(b.time ?? ''), days: Array.isArray(b.days) ? b.days.map(Number) : [] });
		return json({ ok: true, morning: morningCall() });
	} catch (e) {
		error(400, errMsg(e));
	}
}

/** Llamada de prueba, ya (o, con {briefing:true}, el despertador de casa por el altavoz) */
export async function POST({ request }) {
	const b = await body(request).catch(() => ({}) as Record<string, unknown>);
	if (b.briefing) {
		const { buildBriefing, speakBriefing, bedroomSpeaker } = await import('#lib/server/wake-speaker.ts');
		const speaker = bedroomSpeaker();
		if (!speaker) error(400, 'Elige el Echo de tu habitación');
		try {
			const text = await buildBriefing();
			// Que la página no espere a que acabe de hablar
			speakBriefing(text, speaker).catch((e) => console.error('[despertador]', e));
			return json({ ok: true, text });
		} catch (e) {
			error(424, errMsg(e));
		}
	}
	// Organizar los próximos días: ahora o a la hora que digas
	if (b.plan) {
		try {
			if (b.date || b.time) return json({ ok: true, at: scheduleCall({ date: String(b.date ?? ''), time: String(b.time ?? ''), reason: PLAN_LABEL, kind: 'plan' }).at });
			await placeCallNow(PLAN_REASON, 'plan');
			return json({ ok: true });
		} catch (e) {
			error(424, errMsg(e));
		}
	}
	try {
		await placeCallNow('Es una llamada de prueba desde los ajustes del dashboard. Dile que funciona, que ya puede pedirte que le llames, y pregúntale si quiere algo.', 'test');
		return json({ ok: true });
	} catch (e) {
		// Ojo: nada de 502/504, que Cloudflare los cambia por su propia página y se pierde el motivo
		error(424, errMsg(e));
	}
}

/** Cancelar una llamada programada */
export async function DELETE({ request }) {
	const b = await body(request);
	try {
		cancelCall(Number(b.id));
		return json({ ok: true });
	} catch (e) {
		error(400, errMsg(e));
	}
}
