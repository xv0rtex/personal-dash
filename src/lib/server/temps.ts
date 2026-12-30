// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Vigilancia de temperaturas del servidor (CPU y todos los discos, vía disk-agent).
// Avisa por Telegram si algo está muy caliente (al momento) o caliente durante un rato, y cuando baja.
import { getSetting } from './db';
import { activeChannels, send } from './notify';
import { disksEnabled, hostSensors, type DriveTemp, type HostSensors } from './integrations/disks';

export type TempLevel = 'ok' | 'warm' | 'hot' | 'crit';
export type TempReading = { id: string; name: string; temp: number; hot: number; crit: number; level: TempLevel };

/** Umbral de «caliente» de la CPU: lo que diga el chip menos un margen, sin pasar de 85 °C */
export function cpuHot(crit: number | null | undefined): number {
	return Math.min(85, crit ? crit - 10 : 85);
}

/** Umbral de «caliente» de un disco: el aviso del propio NVMe o lo razonable para su tipo */
export function driveHot(d: Pick<DriveTemp, 'kind' | 'warn'>): number {
	if (d.kind === 'nvme') return d.warn && d.warn >= 60 && d.warn <= 90 ? d.warn - 5 : 70;
	return d.kind === 'hdd' ? 50 : 65;
}

function level(temp: number, hot: number, crit: number): TempLevel {
	if (temp >= crit) return 'crit';
	if (temp >= hot) return 'hot';
	if (temp >= hot - 10) return 'warm';
	return 'ok';
}

export function driveLabel(d: Pick<DriveTemp, 'kind' | 'name' | 'model'>): string {
	const kind = d.kind === 'nvme' ? '' : d.kind === 'hdd' ? 'Disco ' : 'SSD ';
	return `${kind}${d.name}${d.model ? ` (${d.model})` : ''}`;
}

/** Todas las lecturas con su umbral y nivel */
export function readings(s: HostSensors): TempReading[] {
	const out: TempReading[] = [];
	if (s.cpu) {
		const hot = cpuHot(s.cpu.crit);
		const crit = Math.min(s.cpu.crit ?? hot + 10, hot + 10);
		out.push({ id: 'cpu', name: `CPU de ${s.host}`, temp: s.cpu.temp, hot, crit, level: level(s.cpu.temp, hot, crit) });
	}
	for (const d of s.drives) {
		if (d.temp == null) continue;
		const hot = driveHot(d);
		const crit = d.crit && d.crit > hot ? Math.min(d.crit, hot + 10) : hot + 10;
		out.push({ id: `disk:${d.name}`, name: driveLabel(d), temp: d.temp, hot, crit, level: level(d.temp, hot, crit) });
		// El sensor más caliente de un NVMe (el controlador suele ir por delante del «Composite»)
		const max = d.sensors.reduce((m, x) => (x.temp > m.temp ? x : m), { label: '', temp: -1 });
		if (d.kind === 'nvme' && max.temp > d.temp + 5) {
			const h = hot + 10;
			out.push({ id: `disk:${d.name}:${max.label}`, name: `${driveLabel(d)} · ${max.label}`, temp: max.temp, hot: h, crit: h + 5, level: level(max.temp, h, h + 5) });
		}
	}
	return out;
}

type State = { since: number; lastSent: number; notified: boolean; peak: number };
const g = globalThis as unknown as { __temps?: Map<string, State> };
const state = (g.__temps ??= new Map());

const SUSTAIN_MS = () => (Number(getSetting('temps.sustainMin', '10')) || 10) * 60_000;
const REPEAT_MS = 2 * 60 * 60_000;

function channels() {
	// Por Telegram (o la app de HA si no hay Telegram); nunca por el altavoz de casa
	return activeChannels().filter((c) => c !== 'speaker');
}

/** Una vez por minuto, desde el planificador */
export async function runTempChecks() {
	if (getSetting('temps.alerts', '1') !== '1' || !channels().length) return;
	// El servidor de Proxmox (disk-agent) y los demás servidores (Ajustes › Servidores)
	const all: TempReading[] = [];
	if (disksEnabled()) {
		const s = await hostSensors();
		if (s) all.push(...readings(s));
	}
	const { serverStates, serversConfigured } = await import('./servers');
	if (serversConfigured())
		for (const st of await serverStates())
			if (st.ok && st.data?.sensors) all.push(...readings(st.data.sensors).map((r) => ({ ...r, id: `srv:${st.id}:${r.id}`, name: r.name.includes(st.name) ? r.name : `${st.name} · ${r.name}` })));
	if (!all.length) return;
	const now = Date.now();
	const seen = new Set<string>();
	for (const r of all) {
		seen.add(r.id);
		let st = state.get(r.id);
		if (r.level === 'hot' || r.level === 'crit') {
			if (!st) state.set(r.id, (st = { since: now, lastSent: 0, notified: false, peak: r.temp }));
			st.peak = Math.max(st.peak, r.temp);
			const crit = r.level === 'crit';
			const due = crit || now - st.since >= SUSTAIN_MS();
			if (due && now - st.lastSent >= (crit && !st.notified ? 0 : REPEAT_MS)) {
				const mins = Math.round((now - st.since) / 60_000);
				await send(
					{
						kind: 'temperatura',
						group: `temp:${r.id}`,
						title: crit ? `${r.name} a ${Math.round(r.temp)} °C` : `${r.name} caliente: ${Math.round(r.temp)} °C`,
						body: crit
							? `Está por encima de lo seguro (${r.crit} °C). Revisa la ventilación o qué lo está machacando.`
							: `Lleva ${mins} min por encima de ${r.hot} °C (máximo ${Math.round(st.peak)} °C). No debería estar así tanto rato.`,
						path: '/casa',
						important: crit
					},
					channels()
				).catch((e) => console.error('[temperaturas]', e));
				st.lastSent = now;
				st.notified = true;
			}
		} else if (st && r.temp < r.hot - 3) {
			if (st.notified)
				await send(
					{ kind: 'temperatura', group: `temp:${r.id}`, title: `${r.name} ya ha bajado`, body: `Ahora a ${Math.round(r.temp)} °C (llegó a ${Math.round(st.peak)} °C).`, path: '/casa' },
					channels()
				).catch(() => {});
			state.delete(r.id);
		}
	}
	// Discos que se han dormido o desconectado: se olvida su estado
	for (const id of state.keys()) if (!seen.has(id)) state.delete(id);
}
