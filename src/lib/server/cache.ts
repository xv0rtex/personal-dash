// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Caché en memoria con TTL y deduplicación de peticiones en vuelo.
type Entry = { value: unknown; expires: number };
const store = new Map<string, Entry>();
const inflight = new Map<string, Promise<unknown>>();

/**
 * Stale-while-revalidate: si el valor ha caducado pero existe, se devuelve al
 * momento y se refresca en segundo plano. Así una fuente lenta no bloquea la página.
 */
export async function cached<T>(key: string, ttlMs: number, fn: () => Promise<T>): Promise<T> {
	const hit = store.get(key);
	if (hit && hit.expires > Date.now()) return hit.value as T;
	if (hit) {
		refresh(key, ttlMs, fn).catch(() => {});
		return hit.value as T;
	}
	return refresh(key, ttlMs, fn);
}

function refresh<T>(key: string, ttlMs: number, fn: () => Promise<T>): Promise<T> {
	const running = inflight.get(key);
	if (running) return running as Promise<T>;
	const p = fn()
		.then((value) => {
			store.set(key, { value, expires: Date.now() + ttlMs });
			return value;
		})
		.finally(() => inflight.delete(key));
	inflight.set(key, p);
	return p;
}

export function invalidate(prefix: string) {
	for (const k of store.keys()) if (k.startsWith(prefix)) store.delete(k);
}

/** Resultado de un widget: o datos, o un error legible, o "no configurado". */
export type Widget<T> =
	| { status: 'ok'; data: T }
	| { status: 'off'; hint: string }
	| { status: 'error'; message: string };

export async function widget<T>(
	enabled: boolean,
	hint: string,
	fn: () => Promise<T>
): Promise<Widget<T>> {
	if (!enabled) return { status: 'off', hint };
	try {
		return { status: 'ok', data: await fn() };
	} catch (e) {
		console.error('[widget]', hint, e);
		return { status: 'error', message: e instanceof Error ? e.message : String(e) };
	}
}

export async function fetchJson<T>(url: string, init?: RequestInit & { timeoutMs?: number }): Promise<T> {
	const ctrl = new AbortController();
	const t = setTimeout(() => ctrl.abort(), init?.timeoutMs ?? 10_000);
	try {
		const res = await fetch(url, { ...init, signal: ctrl.signal });
		if (!res.ok) {
			const text = await res.text().catch(() => '');
			throw new Error(`${res.status} ${res.statusText}${text ? ': ' + text.slice(0, 200) : ''}`);
		}
		return (await res.json()) as T;
	} finally {
		clearTimeout(t);
	}
}
