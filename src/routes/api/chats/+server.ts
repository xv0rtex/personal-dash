// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { json } from '@sveltejs/kit';
import { listChats, type ChatMode } from '#lib/server/chats.ts';

/** Historial: ?mode=dash|plain y ?q= para buscar en títulos y mensajes */
export function GET({ url }) {
	const m = url.searchParams.get('mode');
	const mode: ChatMode | null = m === 'dash' || m === 'plain' ? m : null;
	return json(listChats({ mode, q: url.searchParams.get('q')?.slice(0, 100) ?? '', limit: 150 }));
}
