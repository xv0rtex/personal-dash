// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Claude en el Mac (MCP): ver si hay token, generar uno nuevo (se enseña una sola vez) o quitarlo
import { json } from '@sveltejs/kit';
import { config } from '#lib/server/config.ts';
import { macTokenInfo, newMacToken, revokeMacToken } from '#lib/server/mcp.ts';

export const GET = () => json(macTokenInfo());

export function POST() {
	const token = newMacToken();
	const url = `${config.origin.replace(/\/+$/, '')}/api/mcp`;
	// Para claude_desktop_config.json: la app de Claude lanza mcp-remote, que habla con el dashboard con el token
	const conf = {
		mcpServers: {
			dashboard: {
				command: 'npx',
				args: ['-y', 'mcp-remote@latest', url, '--header', 'Authorization:${DASH_AUTH}'],
				env: { DASH_AUTH: `Bearer ${token}` }
			}
		}
	};
	return json({ ...macTokenInfo(), token, url, config: JSON.stringify(conf, null, 2) });
}

export function DELETE() {
	revokeMacToken();
	return json(macTokenInfo());
}
