// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Proxmox: nodos, almacenamiento y VMs/LXC con su consumo.
// Usamos el fetch de undici (no el global) para poder pasarle su propio Agent.
import { Agent, fetch as undiciFetch } from 'undici';
import { config } from '../config';
import { cached } from '../cache';
import { readings, type TempReading } from '../temps';
import { disksEnabled, hostSensors, listDisks, type ExtDisk, type HostSensors } from './disks';

export type PveNode = {
	name: string;
	online: boolean;
	cpu: number; // %
	cores: number;
	mem: number; // bytes usados
	maxmem: number;
	memPct: number;
	disk: number; // disco raíz
	maxdisk: number;
	uptime: number; // s
	/** Temperatura de la CPU (°C), si disk-agent va en este nodo */
	temp?: number | null;
};

export type PveGuest = {
	id: string; // qemu/105
	vmid: number;
	name: string;
	type: 'qemu' | 'lxc';
	node: string;
	status: string; // running | stopped | paused | unknown
	cpu: number; // % de sus núcleos
	cores: number;
	mem: number;
	maxmem: number;
	uptime: number;
	/** Debería estar encendida: arranca con el nodo (onboot) o tiene la etiqueta watch */
	important: boolean;
	tags: string[];
	/** IPs útiles (la de la LAN, la de Tailscale…; sin las de Docker ni loopback) */
	ips: GuestIp[];
};

export type GuestIp = { ip: string; kind: 'lan' | 'tailscale' | 'otra' };

export type PveStorage = { name: string; node: string; used: number; total: number; pct: number; shared: boolean };

export type Homelab = {
	nodes: PveNode[];
	storage: PveStorage[];
	guests: {
		total: number;
		running: number;
		/** Importantes que no están encendidas: esto es lo que se avisa */
		down: { name: string; type: string; node: string; vmid: number }[];
		list: PveGuest[];
	};
	totals: { cpu: number; mem: number; maxmem: number };
	/** Qué decide qué es importante */
	watchMode: 'tag' | 'onboot';
	/** La misma IP de la LAN en dos máquinas encendidas (choque de IPs) */
	ipConflicts: { ip: string; guests: string[] }[];
	/** Discos externos (disk-agent); null si no está configurado */
	disks: ExtDisk[] | null;
	disksError?: string | null;
	/** Temperaturas del servidor de disk-agent; null si no hay */
	sensors: HostSensors | null;
	/** Cada temperatura con su umbral y nivel (CPU, discos) */
	temps: TempReading[];
	/** De dónde salen las IPs (o por qué no hay) */
	ipSource: 'proxmox' | 'servicio' | null;
};

// Proxmox suele usar certificado autofirmado en la LAN
const insecure = new Agent({ connect: { rejectUnauthorized: false } });

type Resource = {
	id: string;
	type: 'node' | 'qemu' | 'lxc' | 'storage' | string;
	node?: string;
	name?: string;
	storage?: string;
	vmid?: number;
	status?: string;
	cpu?: number;
	maxcpu?: number;
	mem?: number;
	maxmem?: number;
	disk?: number;
	maxdisk?: number;
	uptime?: number;
	template?: number;
	tags?: string;
	shared?: number;
};

async function pve<T>(path: string): Promise<T> {
	const res = await undiciFetch(`${config.pveUrl}/api2/json${path}`, {
		headers: { authorization: `PVEAPIToken=${config.pveTokenId}=${config.pveTokenSecret}` },
		dispatcher: config.pveInsecure ? insecure : undefined,
		signal: AbortSignal.timeout(8000)
	});
	if (res.status === 401) throw new Error('Proxmox rechaza el token (401): revisa PROXMOX_TOKEN_ID y PROXMOX_TOKEN_SECRET');
	if (!res.ok) throw new Error(`Proxmox ${res.status}`);
	return ((await res.json()) as { data: T }).data;
}

// onboot de cada VM/LXC (solo cambia si tocas la configuración): caché de 1 h
const onbootCache = new Map<string, { value: boolean; at: number }>();

async function onboot(g: Resource): Promise<boolean | null> {
	const hit = onbootCache.get(g.id);
	if (hit && Date.now() - hit.at < 60 * 60_000) return hit.value;
	try {
		const cfg = await pve<{ onboot?: number }>(`/nodes/${g.node}/${g.type}/${g.vmid}/config`);
		const value = cfg.onboot === 1;
		onbootCache.set(g.id, { value, at: Date.now() });
		return value;
	} catch {
		return hit?.value ?? null;
	}
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (t: T) => Promise<R>): Promise<R[]> {
	const out: R[] = new Array(items.length);
	let i = 0;
	await Promise.all(
		Array.from({ length: Math.min(limit, items.length) }, async () => {
			while (i < items.length) {
				const k = i++;
				out[k] = await fn(items[k]);
			}
		})
	);
	return out;
}

// ---- IPs de las máquinas ----------------------------------------------------------

const ipNum = (ip: string) => ip.split('.').reduce((n, o) => n * 256 + Number(o), 0);
const inNet = (ip: string, net: string, bits: number) => ipNum(ip) >>> (32 - bits) === ipNum(net) >>> (32 - bits);
const isV4 = (ip: string) => /^\d{1,3}(\.\d{1,3}){3}$/.test(ip);
// Interfaces que no interesan: loopback, puentes de Docker, veth…
const SKIP_IF = /^(lo|docker\d*|br-|veth|cni|flannel|virbr|kube|cali|vxlan|tun\d)/;

/** Clasifica y filtra. ifname: si se sabe de qué interfaz es (Proxmox lo dice; el servicio no). */
function classify(found: { ip: string; ifname?: string }[]): GuestIp[] {
	const out: GuestIp[] = [];
	const add = (ip: string, kind: GuestIp['kind']) => !out.some((x) => x.ip === ip) && out.push({ ip, kind });
	const v4 = found.map((f) => ({ ...f, ip: f.ip.split('/')[0] })).filter((f) => isV4(f.ip));
	const hasLan = v4.some((f) => inNet(f.ip, '192.168.0.0', 16) || inNet(f.ip, '10.0.0.0', 8));
	for (const f of v4) {
		if (f.ifname && SKIP_IF.test(f.ifname)) continue;
		if (inNet(f.ip, '127.0.0.0', 8) || inNet(f.ip, '169.254.0.0', 16)) continue;
		if (inNet(f.ip, '100.64.0.0', 10) || f.ifname === 'tailscale0') add(f.ip, 'tailscale');
		// 172.16-31: casi siempre redes de Docker; solo se enseña si no hay otra de la LAN
		else if (inNet(f.ip, '172.16.0.0', 12)) {
			if (!hasLan && !f.ifname?.startsWith('br')) add(f.ip, 'lan');
		} else if (inNet(f.ip, '192.168.0.0', 16) || inNet(f.ip, '10.0.0.0', 8)) add(f.ip, 'lan');
		else add(f.ip, 'otra');
	}
	return out.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'lan' ? -1 : b.kind === 'lan' ? 1 : a.kind === 'tailscale' ? -1 : 1));
}

type IfaceLxc = { name?: string; inet?: string; 'ip-addresses'?: { 'ip-address': string; 'ip-address-type'?: string }[] };
type IfaceAgent = { result?: { name?: string; 'ip-addresses'?: { 'ip-address': string; 'ip-address-type'?: string }[] }[] };

async function ipsFromProxmox(g: Resource): Promise<GuestIp[]> {
	if (g.type === 'lxc') {
		const ifs = await pve<IfaceLxc[]>(`/nodes/${g.node}/lxc/${g.vmid}/interfaces`);
		return classify(
			(ifs ?? []).flatMap((i) => [
				...(i.inet ? [{ ip: i.inet, ifname: i.name }] : []),
				...(i['ip-addresses'] ?? []).map((a) => ({ ip: a['ip-address'], ifname: i.name }))
			])
		);
	}
	// VM: necesita el agente de invitado (qemu-guest-agent) dentro
	const r = await pve<IfaceAgent>(`/nodes/${g.node}/qemu/${g.vmid}/agent/network-get-interfaces`);
	return classify((r?.result ?? []).flatMap((i) => (i['ip-addresses'] ?? []).map((a) => ({ ip: a['ip-address'], ifname: i.name }))));
}

type ServiceIps = { guests?: { vmid: number; ips?: string[] }[] };

/** IPs de las máquinas encendidas por vmid (5 min de caché; cambian poco). */
function guestIps(running: Resource[]): Promise<{ byVmid: Map<number, GuestIp[]>; source: 'proxmox' | 'servicio' }> {
	return cached('proxmox:ips', 5 * 60_000, async () => {
		const byVmid = new Map<number, GuestIp[]>();
		if (config.pveIpsUrl) {
			const url = /\/ips(\.json)?$/.test(config.pveIpsUrl) ? config.pveIpsUrl : `${config.pveIpsUrl}/ips`;
			const res = await undiciFetch(url, {
				headers: config.pveIpsToken ? { authorization: `Bearer ${config.pveIpsToken}` } : {},
				signal: AbortSignal.timeout(6000)
			});
			if (!res.ok) throw new Error(`El servicio de IPs respondió ${res.status}`);
			for (const g of ((await res.json()) as ServiceIps).guests ?? []) byVmid.set(Number(g.vmid), classify((g.ips ?? []).map((ip) => ({ ip }))));
			return { byVmid, source: 'servicio' as const };
		}
		await mapLimit(running, 6, async (g) => {
			try {
				byVmid.set(g.vmid ?? 0, await ipsFromProxmox(g));
			} catch {
				/* sin agente o sin permiso: esa máquina sin IP */
			}
		});
		return { byVmid, source: 'proxmox' as const };
	});
}

const tagsOf = (r: Resource) => (r.tags ? r.tags.split(/[;, ]/).filter(Boolean) : []);
const pct = (a?: number, b?: number) => (b ? Math.round(((a ?? 0) / b) * 100) : 0);

export async function homelab(): Promise<Homelab> {
	return cached('proxmox', 30_000, async () => {
		const data = await pve<Resource[]>('/cluster/resources');

		// Sin permisos, Proxmox solo devuelve los nodos pelados (sin CPU ni memoria) y ninguna VM
		const bare = data.filter((r) => r.type === 'node');
		if (bare.length && bare.every((n) => n.maxmem === undefined) && !data.some((r) => r.type === 'qemu' || r.type === 'lxc'))
			throw new Error(
				'El token de Proxmox no tiene permisos de lectura. En Datacenter › Permisos › Añadir › Permiso de token API, dale el rol PVEAuditor en «/» con Propagar.'
			);

		const nodes: PveNode[] = data
			.filter((r) => r.type === 'node')
			.map((n) => ({
				name: n.node ?? '?',
				online: n.status === 'online',
				cpu: Math.round((n.cpu ?? 0) * 100),
				cores: n.maxcpu ?? 0,
				mem: n.mem ?? 0,
				maxmem: n.maxmem ?? 0,
				memPct: pct(n.mem, n.maxmem),
				disk: n.disk ?? 0,
				maxdisk: n.maxdisk ?? 0,
				uptime: n.uptime ?? 0
			}))
			.sort((a, b) => a.name.localeCompare(b.name));
		const offline = new Set(nodes.filter((n) => !n.online).map((n) => n.name));

		// Almacenamiento: los compartidos salen una vez por nodo; nos quedamos con uno
		const seen = new Set<string>();
		const storage: PveStorage[] = data
			.filter((r) => r.type === 'storage' && r.status === 'available' && r.maxdisk)
			.filter((s) => {
				const key = s.shared ? `shared:${s.storage}` : `${s.node}:${s.storage}`;
				if (seen.has(key)) return false;
				seen.add(key);
				return true;
			})
			.map((s) => ({
				name: s.storage ?? '?',
				node: s.shared ? 'compartido' : (s.node ?? '?'),
				used: s.disk ?? 0,
				total: s.maxdisk ?? 0,
				pct: pct(s.disk, s.maxdisk),
				shared: !!s.shared
			}))
			.sort((a, b) => b.pct - a.pct);

		const raw = data.filter((r) => (r.type === 'qemu' || r.type === 'lxc') && !r.template);
		const tagged = raw.some((g) => tagsOf(g).includes('watch'));
		// Si no hay etiquetas watch, es importante lo que arranca con el nodo (onboot)
		const boot = tagged
			? raw.map(() => null)
			: await mapLimit(raw, 6, (g) => (g.status === 'running' || offline.has(g.node ?? '') ? Promise.resolve(null) : onboot(g)));

		const list: PveGuest[] = raw
			.map((g, i) => {
				const tags = tagsOf(g);
				const unknownNode = offline.has(g.node ?? '');
				return {
					id: g.id,
					vmid: g.vmid ?? 0,
					name: g.name ?? `${g.type === 'lxc' ? 'CT' : 'VM'} ${g.vmid ?? '?'}`,
					type: g.type as 'qemu' | 'lxc',
					node: g.node ?? '?',
					status: unknownNode ? 'unknown' : (g.status ?? 'unknown'),
					cpu: Math.round((g.cpu ?? 0) * 100),
					cores: g.maxcpu ?? 0,
					mem: g.mem ?? 0,
					maxmem: g.maxmem ?? 0,
					uptime: g.uptime ?? 0,
					important: tagged ? tags.includes('watch') : g.status === 'running' ? (onbootCache.get(g.id)?.value ?? false) : boot[i] === true,
					tags,
					ips: [] as GuestIp[]
				};
			})
			.sort((a, b) => Number(b.status === 'running') - Number(a.status === 'running') || b.cpu - a.cpu || a.name.localeCompare(b.name));

		// IPs (si tarda la primera vez, la página no espera: salen en la siguiente)
		const ipInfo = await Promise.race([
			guestIps(raw.filter((g) => g.status === 'running')).catch((e) => {
				console.warn('[proxmox] IPs:', e instanceof Error ? e.message : e);
				return null;
			}),
			new Promise<null>((r) => setTimeout(() => r(null), 3000))
		]);
		for (const g of list) g.ips = g.status === 'running' ? (ipInfo?.byVmid.get(g.vmid) ?? []) : [];
		const owners = new Map<string, string[]>();
		for (const g of list) if (g.status === 'running') for (const ip of g.ips) if (ip.kind === 'lan') owners.set(ip.ip, [...(owners.get(ip.ip) ?? []), g.name]);
		const ipConflicts = [...owners].filter(([, who]) => who.length > 1).map(([ip, guests]) => ({ ip, guests }));

		// Discos externos: si disk-agent falla, el resto sale igual
		let disks: ExtDisk[] | null = null;
		let disksError: string | null = null;
		let sensors: HostSensors | null = null;
		if (disksEnabled()) {
			[disks, sensors] = await Promise.all([
				listDisks().catch((e) => {
					disksError = e instanceof Error ? e.message : String(e);
					return [];
				}),
				hostSensors()
			]);
			// La CPU, en su nodo (por nombre; con un solo nodo, en ese)
			const node = sensors?.cpu ? (nodes.find((n) => n.name === sensors!.host) ?? (nodes.length === 1 ? nodes[0] : undefined)) : undefined;
			if (node && sensors?.cpu) node.temp = Math.round(sensors.cpu.temp);
		}

		const running = list.filter((g) => g.status === 'running');
		const online = nodes.filter((n) => n.online);
		return {
			nodes,
			storage,
			guests: {
				total: list.length,
				running: running.length,
				down: list
					.filter((g) => g.important && g.status !== 'running' && g.status !== 'unknown')
					.map((g) => ({ name: g.name, type: g.type, node: g.node, vmid: g.vmid })),
				list
			},
			totals: {
				cpu: online.length
					? Math.round(online.reduce((s, n) => s + n.cpu * (n.cores || 1), 0) / online.reduce((s, n) => s + (n.cores || 1), 0))
					: 0,
				mem: online.reduce((s, n) => s + n.mem, 0),
				maxmem: online.reduce((s, n) => s + n.maxmem, 0)
			},
			watchMode: tagged ? 'tag' : 'onboot',
			ipConflicts,
			ipSource: ipInfo?.source ?? null,
			disks,
			disksError,
			sensors,
			temps: sensors ? readings(sensors) : []
		};
	});
}
