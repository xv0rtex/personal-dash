// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Otros servidores (con el agente): ver cómo están, añadir, cambiar, quitar y probar
import { error, json } from '@sveltejs/kit';
import { body } from '#lib/server/http.ts';
import { deleteServer, listServers, saveServer, serverStates, testServer } from '#lib/server/servers.ts';

export async function GET({ url }) {
	return json({ servers: listServers(), states: await serverStates(url.searchParams.has('fresh')) });
}

export async function POST({ request }) {
	const b = await body<{ id?: string; name?: string; url?: string; token?: string; insecure?: boolean; test?: boolean }>(request);
	try {
		if (b.test) {
			const s = await testServer({ id: b.id, url: String(b.url ?? ''), token: String(b.token ?? ''), insecure: !!b.insecure });
			return json({ ok: true, host: s.host, os: s.os });
		}
		return json(saveServer(b));
	} catch (e) {
		const msg = e instanceof Error ? (e.name === 'TimeoutError' ? 'No responde (¿puerto abierto? ¿cortafuegos?)' : e.message === 'fetch failed' ? `No llego: ${(e as { cause?: { code?: string } }).cause?.code ?? 'sin conexión'}` : e.message) : String(e);
		error(400, msg);
	}
}

export function DELETE({ url }) {
	deleteServer(String(url.searchParams.get('id') ?? ''));
	return json({ ok: true });
}
