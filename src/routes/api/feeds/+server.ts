// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error, json } from '@sveltejs/kit';
import { db } from '#lib/server/db.ts';
import { invalidate } from '#lib/server/cache.ts';
import { body, str } from '#lib/server/http.ts';

export async function POST({ request }) {
	const b = await body(request);
	const name = str(b.name, 60);
	const url = str(b.url, 500);
	const category = b.category === 'ciber' ? 'ciber' : 'actualidad';
	if (!name || !/^https?:\/\//.test(url)) error(400, 'Nombre y URL (http/https) obligatorios');
	db.prepare('INSERT INTO feeds (name, url, category) VALUES (?,?,?)').run(name, url, category);
	invalidate('news:');
	return json({ ok: true });
}

export async function PATCH({ request }) {
	const b = await body(request);
	db.prepare('UPDATE feeds SET enabled = ? WHERE id = ?').run(b.enabled ? 1 : 0, Number(b.id));
	invalidate('news:');
	return json({ ok: true });
}

export async function DELETE({ request }) {
	const b = await body(request);
	db.prepare('DELETE FROM feeds WHERE id = ?').run(Number(b.id));
	invalidate('news:');
	return json({ ok: true });
}
