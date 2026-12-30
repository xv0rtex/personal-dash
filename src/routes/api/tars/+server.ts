// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error, json } from '@sveltejs/kit';
import { body, errMsg, str } from '#lib/server/http.ts';
import { answerNudge, saveTarsSettings, tarsSettings, unmute } from '#lib/server/tars.ts';

// Contestar a una propuesta (los mismos botones que en Telegram)
export async function POST({ request }) {
	const b = await body<{ id?: number; op?: string }>(request);
	try {
		return json({ text: (await answerNudge(Number(b.id), str(b.op, 20))).text });
	} catch (e) {
		error(400, errMsg(e));
	}
}

// Cuánto te escribe, a qué horas y la pausa
export async function PUT({ request }) {
	saveTarsSettings(await body(request));
	return json(tarsSettings());
}

// Volver a hablarte de un tema que silenciaste
export async function DELETE({ request }) {
	unmute(str((await body<{ key?: string }>(request)).key, 200));
	return json({ ok: true });
}
