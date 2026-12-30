// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { config, integrations } from '#lib/server/config.ts';
import { agentOutdated, driveHistory, driveWriters, hostUnits, RANGES, type Range } from '#lib/server/diskhealth.ts';
import { disksEnabled, hostSensors } from '#lib/server/integrations/disks.ts';
import { homelab } from '#lib/server/integrations/proxmox.ts';
import { spaceFullIn, spaceHistory, spaces } from '#lib/server/space.ts';

export async function load({ url }) {
	const q = url.searchParams.get('rango') ?? '';
	const range: Range = Object.hasOwn(RANGES, q) ? (q as Range) : '24h';
	const [s, lab] = await Promise.all([disksEnabled() ? hostSensors() : null, integrations.proxmox() ? homelab().catch(() => null) : null]);
	const drives = s?.drives ?? [];
	// Sin elegir, el más gastado
	const drive = drives.find((d) => d.name === url.searchParams.get('disco')) ?? [...drives].sort((a, b) => (b.health?.percentage_used ?? -1) - (a.health?.percentage_used ?? -1))[0] ?? null;

	const nameOf = (id: string) => {
		const vmid = Number(id.split(':')[1]);
		return lab?.guests.list.find((g) => g.vmid === vmid)?.name ?? `CT/VM ${vmid}`;
	};
	const who = drive ? driveWriters(drive) : null;
	const space = lab ? spaces(lab) : [];
	const chosen = space.find((x) => x.id === url.searchParams.get('espacio')) ?? space[0] ?? null;
	return {
		configured: disksEnabled(),
		range,
		drives: drives.map((d) => ({ name: d.name, model: d.model })),
		drive,
		history: drive ? driveHistory(drive, range) : null,
		who: who && { ...who, list: who.list.map((w) => ({ ...w, name: w.id.startsWith('guest:') ? nameOf(w.id) : null })) },
		units: hostUnits(),
		outdated: agentOutdated(drives),
		agentHost: disksEnabled() && URL.canParse(config.disksUrl) ? new URL(config.disksUrl).hostname : '',
		space: space.map((x) => ({ ...x, fullIn: spaceFullIn(x.id) })),
		spaceOf: chosen && { id: chosen.id, name: chosen.name, node: chosen.node, ...spaceHistory(chosen.id, Math.max(RANGES[range].ms, RANGES['7d'].ms)) }
	};
}
