// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Llamadas directas al MCP del dashboard desde este servicio (no desde Claude):
// el contexto al empezar la llamada y guardar la conversación al colgar.
import { config } from './config.js';

export async function callDash(name: string, args: Record<string, unknown> = {}, timeoutMs = 5000): Promise<string> {
	const res = await fetch(config.mcpUrl, {
		method: 'POST',
		headers: { authorization: `Bearer ${config.secret}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
		body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
		signal: AbortSignal.timeout(timeoutMs)
	}).catch((e: Error & { cause?: { code?: string; message?: string } }) => {
		// «fetch failed» a secas no dice nada: con el motivo y la dirección se ve si es la red
		throw new Error(`no llego al dashboard en ${config.mcpUrl} (${e.cause?.code ?? e.cause?.message ?? e.message})`);
	});
	if (!res.ok) throw new Error(`dashboard ${res.status}`);
	const data = (await res.json()) as { result?: { content?: { text?: string }[]; isError?: boolean }; error?: { message?: string } };
	if (data.error) throw new Error(data.error.message ?? 'error');
	const text = data.result?.content?.map((c) => c.text ?? '').join('\n') ?? '';
	if (data.result?.isError) throw new Error(text.slice(0, 200));
	return text;
}
