// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error, json } from '@sveltejs/kit';
import { sendToMac } from '#lib/server/sync.ts';
import { readChatFile } from '#lib/server/chatfiles.ts';
import { recordingRequest, voiceRecordings } from '#lib/server/calls.ts';
import { body, errMsg, str } from '#lib/server/http.ts';

const stamp = (ms: number) => {
	const p = new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(ms);
	const g = (t: string) => p.find((x) => x.type === t)?.value ?? '';
	return `${g('day')}-${g('month')}-${g('year')} ${g('hour')}.${g('minute')}`;
};

/** «Al Mac»: { kind: 'chat' | 'telegram' | 'recording', id } → lo deja en Dash/Archivos */
export async function POST({ request }) {
	const b = await body(request);
	const id = str(b.id, 200);
	try {
		if (b.kind === 'chat') {
			const f = readChatFile(id);
			if (!f) error(404, 'Ese archivo ya no está');
			return json(await sendToMac('chat', f.meta.name, f.data));
		}
		if (b.kind === 'telegram') {
			const { tgFileRefs, readTgFile } = await import('#lib/server/tgfiles.ts');
			const [f] = tgFileRefs([id.startsWith('tg:') ? id : `tg:${id}`]);
			if (!f) error(404, 'Ese archivo de Telegram ya no está');
			return json(await sendToMac('telegram', f.name, readTgFile(f)));
		}
		if (b.kind === 'recording') {
			const rec = (await voiceRecordings()).find((r) => r.file === id);
			if (!rec) error(404, 'Esa grabación ya no está');
			const res = await recordingRequest(rec.file);
			if (!res.ok) error(424, `El servidor de voz responde ${res.status}`);
			const label = rec.ref.startsWith('agente:') ? 'Llamada en tu nombre' : 'Llamada';
			return json(await sendToMac('llamadas', `${label} ${stamp(rec.at)}.wav`, Buffer.from(await res.arrayBuffer())));
		}
		error(400, 'Tipo no válido');
	} catch (e) {
		if (e && typeof e === 'object' && 'status' in e) throw e;
		error(400, errMsg(e));
	}
}
