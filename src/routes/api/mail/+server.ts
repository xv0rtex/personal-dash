// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { json } from '@sveltejs/kit';
import { mailList, unreadCounts } from '#lib/server/mail.ts';
import { invalidate } from '#lib/server/cache.ts';

// Bandeja unificada: ?account=ID, ?unread=1, ?q=búsqueda. ?counts=1 solo los no leídos por cuenta.
export async function GET({ url }) {
	if (url.searchParams.get('counts')) return json({ counts: await unreadCounts() });
	// «Actualizar»: sin la copia de hace un momento
	if (url.searchParams.get('fresh')) invalidate('mail:list:');
	const account = Number(url.searchParams.get('account')) || undefined;
	return json(
		await mailList({
			account,
			unread: url.searchParams.get('unread') === '1',
			q: url.searchParams.get('q') ?? '',
			limit: Number(url.searchParams.get('limit')) || 40
		})
	);
}
