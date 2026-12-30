// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error, json } from '@sveltejs/kit';
import { chat, type ChatMessage } from '#lib/server/assistant.ts';
import { PLAIN_MODELS, startDashChat, startPlainChat, type PlainMessage, type PlainModel } from '#lib/server/plainchat.ts';
import { integrations } from '#lib/server/config.ts';
import { CHAT_ID } from '#lib/server/chats.ts';
import { body, errMsg } from '#lib/server/http.ts';

const FILE_ID = /^[a-f0-9]{24}$/;

/** Con el dashboard, los archivos van por referencia (attachments.ts) */
const toDash = (m: PlainMessage): ChatMessage => ({ role: m.role, content: m.content, ...(m.files?.length ? { files: m.files.map((f) => `chat:${f}`) } : {}) });

export async function POST({ request }) {
	if (!integrations.claude()) error(503, 'IA no configurada: falta CLAUDE_CODE_OAUTH_TOKEN en el .env');
	const { messages, mode, model, chat: chatId, job: asJob } = await body<{ messages: PlainMessage[]; mode?: unknown; model?: unknown; chat?: unknown; job?: unknown }>(request);
	if (!Array.isArray(messages) || messages.length === 0) error(400, 'Sin mensajes');
	const plain = mode === 'plain';
	const clean: PlainMessage[] = messages
		.filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
		.map((m) => {
			const files = Array.isArray(m.files) ? m.files.filter((f): f is string => typeof f === 'string' && FILE_ID.test(f)).slice(0, 20) : [];
			return { role: m.role, content: m.content, ...(files.length ? { files } : {}) };
		})
		.filter((m) => m.content.trim() || m.files?.length);
	// Con el dashboard puede empezar una pregunta de TARS que estás contestando
	while (plain && clean.length && clean[0].role !== 'user') clean.shift();
	if (!clean.some((m) => m.role === 'user')) error(400, 'Sin mensajes');
	try {
		// Limpio: sin nada del dashboard ni de la memoria. Va como trabajo: la web pregunta si ya está
		if (plain)
			return json({
				job: startPlainChat(clean, PLAIN_MODELS.includes(model as PlainModel) ? (model as PlainModel) : 'sonnet', typeof chatId === 'string' && CHAT_ID.test(chatId) ? chatId : null)
			});
		// Con job: la web va preguntando y enseña los pasos (qué consulta, qué apunta)
		if (asJob === true) return json({ job: startDashChat(clean.map(toDash)) });
		return json(await chat(clean.map(toDash)));
	} catch (e) {
		console.error('[assistant]', e);
		error(500, errMsg(e));
	}
}
