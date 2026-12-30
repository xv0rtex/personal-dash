// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { listServers, proxmoxServer, serverStates } from '#lib/server/servers.ts';

export async function load() {
	const [states, proxmox] = await Promise.all([serverStates().catch(() => []), proxmoxServer().catch(() => null)]);
	return { servers: listServers(), states, proxmox };
}
