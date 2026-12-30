// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { json } from '@sveltejs/kit';
import { config, integrations } from '#lib/server/config.ts';
import { voiceAuth } from '#lib/server/voice-sign.ts';

// Diagnóstico de la llamada: comprueba desde el servidor que todo encaja y dice qué falla.
export async function GET() {
	const problems: string[] = [];
	if (!integrations.call()) {
		problems.push('Falta VOICE_URL o VOICE_SECRET en el .env del dashboard.');
		return json({ ok: false, problems });
	}
	const auth = voiceAuth('health');
	let h: { ok?: boolean; missing?: string[]; origin?: string; secretOk?: boolean; mcp?: string; claude?: string } | null = null;
	try {
		const res = await fetch(`${config.voiceUrl}/health`, { headers: { authorization: auth }, signal: AbortSignal.timeout(8000) });
		h = await res.json().catch(() => null);
		if (!h) problems.push(`${config.voiceUrl}/health no responde como el servidor de voz (HTTP ${res.status}).`);
	} catch (e) {
		const local = /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(config.voiceUrl);
		problems.push(
			local
				? `El dashboard no llega al servidor de voz en ${config.voiceUrl}: dentro del contenedor del dashboard «localhost» es el propio contenedor. Pon en VOICE_URL la IP del servidor (p. ej. http://192.168.1.50:8790).`
				: `El dashboard no llega al servidor de voz en ${config.voiceUrl} (${e instanceof Error ? e.message : e}). ¿Está arrancado y el puerto 8790 accesible desde el dashboard?`
		);
	}
	if (h) {
		if (h.missing?.length) problems.push(`Al .env del servidor de voz le falta: ${h.missing.join(', ')}.`);
		if (h.secretOk === false) problems.push('VOICE_SECRET no es igual en los dos .env.');
		if (h.origin !== undefined && h.origin !== config.origin)
			problems.push(`ALLOWED_ORIGIN del servidor de voz es «${h.origin}» y tiene que ser exactamente «${config.origin}».`);
		if (h.mcp && h.mcp !== 'ok') problems.push(`El servidor de voz no puede usar el dashboard: ${h.mcp}.`);
		if (h.claude && h.claude !== 'ok') problems.push(`Servidor de voz: ${h.claude}.`);
	}
	return json({ ok: problems.length === 0, problems, voice: h });
}
