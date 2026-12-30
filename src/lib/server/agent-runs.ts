// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Las conversaciones de TARS que están en marcha. Cada una abre su propia llave de un solo uso para
// /api/mcp: Claude Code entra con ella y solo ve las herramientas de esa conversación, por el código que
// la lanzó (assistant.ts), que es quien sabe si ha entrado contenido de terceros, qué se ha hecho y
// cuándo parar. Al acabar, la llave deja de valer.
import { createHash, randomBytes } from 'node:crypto';

export type AgentTool = { name: string; description: string; inputSchema: unknown; _meta?: Record<string, unknown> };
export type AgentRun = {
	tools: AgentTool[];
	call: (name: string, input: Record<string, any>) => Promise<{ text: string; isError?: boolean }>;
};

const runs = new Map<string, AgentRun>();
const hash = (t: string) => createHash('sha256').update(t).digest('hex');

export function openRun(run: AgentRun): { token: string; close: () => void } {
	const token = `run_${randomBytes(32).toString('base64url')}`;
	const key = hash(token);
	runs.set(key, run);
	return { token, close: () => void runs.delete(key) };
}

export const runFor = (header: string | null): AgentRun | null => (header?.startsWith('Bearer run_') ? (runs.get(hash(header.slice(7))) ?? null) : null);
