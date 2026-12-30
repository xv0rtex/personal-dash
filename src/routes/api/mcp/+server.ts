// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error, json } from '@sveltejs/kit';
import { mcpAuthorized, mcpHandle, mcpHandleRun } from '#lib/server/mcp.ts';
import { runFor } from '#lib/server/agent-runs.ts';
import { clientIp } from '#lib/server/http.ts';

// Freno simple por IP para intentos con token malo
const fails = new Map<string, { n: number; until: number }>();

function guard(request: Request, ip: string) {
	const f = fails.get(ip);
	if (f && f.until > Date.now()) error(429, 'Demasiados intentos');
	const client = mcpAuthorized(request.headers.get('authorization'));
	if (!client) {
		const n = (f?.n ?? 0) + 1;
		fails.set(ip, { n, until: n >= 5 ? Date.now() + 10 * 60_000 : 0 });
		error(401, 'Token no válido');
	}
	fails.delete(ip);
	return client;
}

export async function POST({ request, getClientAddress }) {
	// TARS contestando en el chat: con la llave de esa conversación, que solo vale mientras dura
	const run = runFor(request.headers.get('authorization'));
	const client = run ? null : guard(request, clientIp(getClientAddress, request));
	const body = await request.json().catch(() => null);
	const out = run ? await mcpHandleRun(body, run) : await mcpHandle(body, client!);
	if (out === null) return new Response(null, { status: 202 });
	return json(out);
}

// Sin flujo SSE desde el servidor
export function GET() {
	return new Response(null, { status: 405, headers: { allow: 'POST' } });
}

export function DELETE({ request, getClientAddress }) {
	if (runFor(request.headers.get('authorization'))) return new Response(null, { status: 204 });
	guard(request, clientIp(getClientAddress, request));
	return new Response(null, { status: 204 });
}
