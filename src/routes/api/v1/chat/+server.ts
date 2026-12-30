// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// POST { messages: [{ role: "user"|"assistant", content }] } → { reply, actions }
// Lo mismo que el chat de la web. Las acciones delicadas (borrar, llamar a alguien…)
// vuelven con status "pending": se confirman con POST /api/v1/actions/{id}/confirm.
import { ApiError, readBody, v1 } from '#lib/server/api-v1.ts';
import { chat, type ChatMessage } from '#lib/server/assistant.ts';
import { integrations } from '#lib/server/config.ts';

export const POST = v1('chat', async ({ request }) => {
	if (!integrations.claude()) throw new ApiError(503, 'Claude no está configurado en el dashboard');
	const b = await readBody(request);
	const raw = Array.isArray(b.messages) ? (b.messages as ChatMessage[]) : [];
	const clean = raw
		.filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
		.slice(-20)
		.map((m) => ({ role: m.role, content: m.content.slice(0, 4000) }));
	while (clean.length && clean[0].role !== 'user') clean.shift();
	if (!clean.length || clean.at(-1)!.role !== 'user') throw new ApiError(400, 'messages tiene que acabar con un mensaje del usuario');
	return chat(clean, 'app');
});
