// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Cliente fino para la API propia. Lanza Error con el mensaje del servidor.
export async function api<T = unknown>(
	path: string,
	opts: { method?: string; body?: unknown } = {}
): Promise<T> {
	const method = opts.method ?? (opts.body === undefined ? 'GET' : 'POST');
	// Siempre con cuerpo JSON salvo GET: sin tipo, SvelteKit lo trata como formulario y lo
	// rechaza por CSRF («Cross-site DELETE form submissions are forbidden»)
	const payload = opts.body !== undefined ? opts.body : method === 'GET' || method === 'HEAD' ? undefined : {};
	const res = await fetch(path, {
		method,
		headers: payload === undefined ? undefined : { 'content-type': 'application/json' },
		body: payload === undefined ? undefined : JSON.stringify(payload)
	});
	// 401 = sesión caducada, salvo en el propio login (ahí es «contraseña incorrecta»)
	if (res.status === 401 && !path.startsWith('/api/auth/')) {
		location.href = '/login';
		throw new Error('Sesión caducada');
	}
	const data = await res.json().catch(() => null);
	if (!res.ok) {
		const msg = (data as { message?: string } | null)?.message;
		if (msg) throw new Error(msg);
		// Sin JSON: la respuesta no viene de la app sino del túnel o del proxy
		throw new Error(
			[502, 503, 504, 520, 521, 522, 523, 524].includes(res.status)
				? `el servidor no ha contestado (${res.status}). Mira si el contenedor sigue vivo: docker compose ps y docker compose logs --tail 80 vida`
				: `Error ${res.status}`
		);
	}
	return data as T;
}
