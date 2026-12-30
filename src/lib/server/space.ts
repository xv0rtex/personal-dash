// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Espacio ocupado en el Proxmox: el disco raíz de cada nodo y sus almacenamientos. Guarda una lectura
// por hora (un año) y avisa cuando se llenan, antes de que las máquinas empiecen a fallar.
import { db, getSetting, setSetting } from './db';
import { fullIn, spaceLevel, type SpaceLevel } from './disk-rules';
import { integrations } from './config';
import { homelab, type Homelab } from './integrations/proxmox';
import { activeChannels, send } from './notify';

const HOUR = 3_600_000;
export type Space = { id: string; name: string; node: string; root: boolean; used: number; total: number; pct: number };

/** El raíz y el almacenamiento «local» suelen ser el mismo disco: sale una vez */
export function spaces(lab: Pick<Homelab, 'nodes' | 'storage'>): Space[] {
	const pct = (used: number, total: number) => Math.round((used / total) * 1000) / 10;
	const roots: Space[] = lab.nodes.filter((n) => n.online && n.maxdisk).map((n) => ({ id: `${n.name}:/`, name: 'raíz', node: n.name, root: true, used: n.disk, total: n.maxdisk, pct: pct(n.disk, n.maxdisk) }));
	const rest = lab.storage
		.filter((s) => s.total && !roots.some((r) => r.node === s.node && Math.abs(r.total - s.total) < r.total * 0.001 && Math.abs(r.used - s.used) < r.total * 0.02))
		.map((s) => ({ id: `${s.node}:${s.name}`, name: s.name, node: s.node, root: false, used: s.used, total: s.total, pct: pct(s.used, s.total) }));
	return [...roots, ...rest].sort((a, b) => b.pct - a.pct);
}

const insert = db.prepare('INSERT OR REPLACE INTO space_hist (name, at, used, total) VALUES (?, ?, ?, ?)');
const REPEAT = 24 * HOUR;
type Mark = { level: SpaceLevel; at: number };

async function check(s: Space, now: number) {
	const key = `space.mark:${s.id}`;
	const prev = JSON.parse(getSetting(key, '{"level":0,"at":0}')) as Mark;
	const level = spaceLevel(s.pct, prev.level);
	// Al 95 % insiste una vez al día
	const up = level > prev.level || (level === 95 && now - prev.at >= REPEAT);
	if (level === prev.level && !up) return;
	setSetting(key, JSON.stringify({ level, at: up ? now : prev.at } satisfies Mark));
	const ch = activeChannels().filter((c) => c !== 'speaker');
	if (!ch.length) return;
	const what = s.root ? `El disco raíz de ${s.node}` : `El almacenamiento ${s.name}`;
	const free = `Quedan ${((s.total - s.used) / 1e9).toFixed(1).replace('.', ',')} GB libres.`;
	const path = '/casa/discos#espacio';
	if (up)
		await send(
			{
				kind: 'disco',
				group: `espacio:${s.id}`,
				title: `${what} está al ${Math.floor(s.pct)} %`,
				body: level === 95 ? `${free} Si se llena, las máquinas que viven ahí pueden pararse o perder datos.` : `${free} Buen momento para borrar copias o ISOs viejas.`,
				path,
				important: level === 95
			},
			ch
		);
	else if (level === 0) await send({ kind: 'disco', group: `espacio:${s.id}`, title: `${what} ya tiene sitio`, body: `Ahora al ${Math.floor(s.pct)} %. ${free}`, path }, ch);
}

let lastSlot = 0;
/** Desde el planificador, cada minuto: mira cada 5 */
export async function runSpaceChecks(now = Date.now()) {
	const slot = Math.floor(now / (5 * 60_000));
	if (!integrations.proxmox() || slot === lastSlot) return;
	const lab = await homelab();
	lastSlot = slot;
	const at = Math.floor(now / HOUR) * HOUR;
	for (const s of spaces(lab)) {
		insert.run(s.id, at, s.used, s.total);
		await check(s, now);
	}
}

export const cleanupSpace = () => db.prepare('DELETE FROM space_hist WHERE at < ?').run(Date.now() - 365 * 24 * HOUR);

const rowsOf = (id: string, from: number) => db.prepare('SELECT at, used, total FROM space_hist WHERE name = ? AND at >= ? ORDER BY at').all(id, from) as { at: number; used: number; total: number }[];

export function spaceHistory(id: string, ms: number) {
	const rows = rowsOf(id, Date.now() - ms);
	// Para un mes basta con un punto cada 6 horas; para un año, uno al día
	const step = ms > 60 * 24 * HOUR ? 24 * HOUR : ms > 8 * 24 * HOUR ? 6 * HOUR : HOUR;
	const by = new Map(rows.map((r) => [Math.floor(r.at / step), r]));
	return { step, points: [...by.values()].map((r) => ({ t: r.at, v: Math.round((r.used / r.total) * 1000) / 10 })) };
}

export const spaceFullIn = (id: string) => fullIn(rowsOf(id, Date.now() - 14 * 24 * HOUR));
