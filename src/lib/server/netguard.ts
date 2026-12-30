// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Pedir algo a internet sin poder acabar en la red de casa (SSRF, auditoría M1). Para lo que se baja
// de un enlace que no controlas (la vista previa de un regalo): se comprueba la IP REAL a la que se
// conecta (también tras resolver el DNS, así que «192.168.1.10.nip.io» o un DNS que cambia no
// cuelan) y cada redirección se revisa de nuevo.
import { lookup as dnsLookup, type LookupAddress } from 'node:dns';
import { isIP } from 'node:net';
import { Agent, fetch as undiciFetch, type RequestInit, type Response } from 'undici';

const v4 = (ip: string) => ip.split('.').map(Number);

/** ¿Es una IP de red privada, local, reservada o de multidifusión? */
export function isPrivateIp(ip: string): boolean {
	const addr = ip.replace(/^\[|\]$/g, '').toLowerCase();
	if (isIP(addr) === 4) {
		const [a, b] = v4(addr);
		return (
			a === 0 ||
			a === 10 ||
			a === 127 ||
			(a === 100 && b >= 64 && b <= 127) || // CGNAT (y Tailscale)
			(a === 169 && b === 254) ||
			(a === 172 && b >= 16 && b <= 31) ||
			(a === 192 && b === 168) ||
			(a === 192 && b === 0 && v4(addr)[2] === 0) ||
			(a === 198 && (b === 18 || b === 19)) ||
			a >= 224
		);
	}
	if (isIP(addr) === 6) {
		if (addr === '::' || addr === '::1') return true;
		const mapped = addr.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
		if (mapped) return isPrivateIp(mapped[1]);
		// La misma en hexadecimal: así la deja URL («[::ffff:127.0.0.1]» → «[::ffff:7f00:1]»)
		const hex = addr.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
		if (hex) {
			const [hi, lo] = [parseInt(hex[1], 16), parseInt(hex[2], 16)];
			return isPrivateIp(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`);
		}
		// Fuera también lo que lleva una IPv4 dentro (::a.b.c.d, 6to4, NAT64, Teredo) o está escrito raro
		return /^(::|0+:|fc|fd|fe[89a-f]|ff|2002:|64:ff9b:|2001:0{0,3}:|2001:0?db8:)/.test(addr);
	}
	return true; // lo que no es una IP válida, por si acaso, no
}

/** Solo conecta a IPs públicas: el DNS se resuelve aquí y se mira cada dirección */
const publicAgent = new Agent({
	connect: {
		lookup(host: string, opts: object, cb: (err: Error | null, address: string | LookupAddress[], family?: number) => void) {
			dnsLookup(host, { ...(opts as Record<string, unknown>), all: true }, (err, addrs) => {
				if (err) return cb(err, '');
				const list = addrs as LookupAddress[];
				if (!list.length || list.some((a) => isPrivateIp(a.address))) return cb(new Error('Ese enlace lleva a una dirección privada'), '');
				if ((opts as { all?: boolean }).all) return cb(null, list);
				cb(null, list[0].address, list[0].family);
			});
		}
	} as never
});

/** fetch a internet que se niega a ir a la red local, ni directo ni con redirecciones */
export async function fetchPublic(url: string, init: RequestInit = {}, maxHops = 5): Promise<Response> {
	let u = new URL(url);
	for (let hop = 0; hop <= maxHops; hop++) {
		if (!/^https?:$/.test(u.protocol)) throw new Error('Solo enlaces http o https');
		const host = u.hostname.replace(/^\[|\]$/g, '');
		if (/^localhost$|\.localhost$|\.local$|\.lan$|\.internal$|\.home\.arpa$/i.test(host)) throw new Error('Ese enlace lleva a la red local');
		if (isIP(host) && isPrivateIp(host)) throw new Error('Ese enlace lleva a una dirección privada');
		const res = await undiciFetch(u, { ...init, redirect: 'manual', dispatcher: publicAgent });
		const loc = res.headers.get('location');
		if (res.status >= 300 && res.status < 400 && loc) {
			await res.body?.cancel().catch(() => {});
			u = new URL(loc, u);
			continue;
		}
		return res;
	}
	throw new Error('Demasiadas redirecciones');
}
