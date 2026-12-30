// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Discos externos del servidor de Proxmox: los da (y los apaga y enciende) disk-agent, un
// servicio pequeño en el host (carpeta disk-agent/ del repo). DISKS_URL y DISKS_TOKEN.
import { config } from '../config';
import { cached, invalidate } from '../cache';

export type ExtDisk = {
	name: string;
	label: string;
	mount: string;
	mounted: boolean;
	/** El sistema lo ve (está enchufado y con corriente) */
	present: boolean;
	device?: string | null;
	model?: string | null;
	size?: number;
	transport?: string | null;
	rotational?: boolean | null;
	/** 'active' = girando · 'standby' = en reposo */
	power?: 'active' | 'standby' | null;
	total?: number;
	used?: number;
	free?: number;
	smart?: { passed: boolean | null; temperature: number | null; power_on_hours: number | null; reallocated: number | null; pending: number | null } | null;
	/** LXC que montan este disco */
	containers?: { vmid: string; name: string; running: boolean }[];
	/** Al apagar o encender, se reinician esos LXC (si no, hay que apagarlos antes) */
	restart_containers?: boolean;
	/** Montado pero colgado (el proceso de FUSE murió): se arregla con «Encender» */
	stale?: boolean;
	error?: string;
	warning?: string;
};

export const disksEnabled = () => !!(config.disksUrl && config.disksToken);

async function call<T>(path: string, method = 'GET'): Promise<T> {
	let res: Response;
	try {
		res = await fetch(`${config.disksUrl}${path}`, {
			method,
			headers: { authorization: `Bearer ${config.disksToken}` },
			signal: AbortSignal.timeout(method === 'GET' ? 8000 : 300_000) // apagar un contenedor puede tardar
		});
	} catch (e) {
		throw new Error(`No llego a disk-agent (${e instanceof Error ? e.message : e}). ¿Está arrancado en el Proxmox?`);
	}
	const data = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
	if (!res.ok) throw new Error(data?.error ?? `disk-agent respondió ${res.status}`);
	return data as T;
}

/** Los discos (20 s de caché: preguntar no los despierta, pero tampoco hace falta a cada rato) */
export function listDisks(): Promise<ExtDisk[]> {
	return cached('disks', 20_000, async () => (await call<{ disks: ExtDisk[] }>('/disks')).disks);
}

/** Encender (montar) o apagar (desmontar y reposo) un disco. Devuelve cómo ha quedado. */
export async function setDiskPower(name: string, on: boolean): Promise<ExtDisk> {
	if (!/^[A-Za-z0-9_-]{1,40}$/.test(name)) throw new Error('Nombre de disco no válido');
	try {
		const r = await call<{ disk: ExtDisk }>(`/disks/${name}/${on ? 'on' : 'off'}`, 'POST');
		return r.disk;
	} finally {
		invalidate('disks');
		invalidate('proxmox');
	}
}

/** Temperaturas del servidor donde va disk-agent (CPU, NVMe…). */
export type DriveTemp = {
	name: string;
	model: string | null;
	size: number;
	transport: string | null;
	kind: 'nvme' | 'ssd' | 'hdd';
	temp: number | null;
	/** Umbrales que da el propio disco (NVMe: aviso y crítico) */
	warn: number | null;
	crit: number | null;
	sensors: { label: string; temp: number }[];
	/** En reposo: no se le pregunta para no despertarlo */
	standby: boolean;
	health: {
		passed?: boolean | null;
		critical_warning?: number | null;
		percentage_used?: number | null;
		media_errors?: number | null;
		warning_temp_min?: number | null;
		critical_temp_min?: number | null;
		/** Desde siempre, en bytes. undefined = agente antiguo */
		written_bytes?: number | null;
		read_bytes?: number | null;
		power_on_hours?: number | null;
		/** Celdas de reserva que quedan (%) y por debajo de cuánto preocupa */
		available_spare?: number | null;
		spare_threshold?: number | null;
		unsafe_shutdowns?: number | null;
		reallocated?: number | null;
		pending?: number | null;
	} | null;
	/** Desde que arrancó el servidor, en total y por máquina («guest:105», «swap»). undefined = agente antiguo */
	io?: { read: number; written: number; uptime: number; sources: { id: string; dev: string; bytes: number }[] };
};

export type HostSensors = {
	host: string;
	cpu: { temp: number; crit: number | null; max?: number | null; label: string; chip: string; cores?: { label: string; temp: number }[] } | null;
	nvme: { label: string; temp: number }[];
	drives: DriveTemp[];
	other: { chip: string; label: string; temp: number; crit: number | null }[];
	/** Lo que escribe cada servicio del propio servidor desde que arrancó el agente (en cualquier disco) */
	host_io?: { since: number; units: { name: string; bytes: number }[] } | null;
};

/**
 * Las temperaturas (30 s de caché). null si disk-agent no las da: versión antigua (sin /sensors)
 * o un servidor sin sensores a la vista (una VM, por ejemplo).
 */
export function hostSensors(): Promise<HostSensors | null> {
	return cached('sensors', 30_000, async () => {
		try {
			const r = await call<HostSensors>('/sensors');
			return r.cpu || r.nvme?.length || r.drives?.length
				? { host: r.host, cpu: r.cpu, nvme: r.nvme ?? [], drives: r.drives ?? [], other: r.other ?? [], host_io: r.host_io ?? null }
				: null;
		} catch {
			return null;
		}
	});
}
