// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Altavoz de casa (Echo con Alexa Media Player): ajustes y prueba.
import { error, json } from '@sveltejs/kit';
import { body, errMsg } from '#lib/server/http.ts';
import { saveSpeakerSettings, say, type SpeakerSettings } from '#lib/server/speaker.ts';

export async function PUT({ request }) {
	const b = await body<Partial<SpeakerSettings>>(request);
	try {
		return json(saveSpeakerSettings(b));
	} catch (e) {
		error(400, errMsg(e));
	}
}

// Prueba: lo dice ya (aunque sea hora de silencio, porque lo has pedido tú)
export async function POST({ request }) {
	const b = await body<{ text?: string }>(request);
	try {
		await say(typeof b.text === 'string' && b.text.trim() ? b.text : 'Hola, soy tu asistente. Así te avisaré por aquí.', { force: true });
		return json({ ok: true });
	} catch (e) {
		error(502, errMsg(e));
	}
}
