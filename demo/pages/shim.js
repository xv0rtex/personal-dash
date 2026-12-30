// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Demo estática: aquí no hay servidor. Lo que la web pediría a la API sale de respuestas ya
// guardadas (MAPA), y lo que cambiaría datos contesta como la demo normal: no se guarda.
(() => {
	const BASE = '__BASE__';
	const MAPA = __MAPA__;
	const real = window.fetch.bind(window);
	const json = (status, data) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });

	/** Ruta sin la carpeta y con los parámetros ordenados: la clave de MAPA */
	const key = (url) => {
		const u = new URL(url, location.href);
		if (u.origin !== location.origin) return null;
		const path = u.pathname.startsWith(BASE + '/') ? u.pathname.slice(BASE.length) : u.pathname;
		const q = [...u.searchParams].filter(([k]) => !k.startsWith('x-sveltekit') && k !== 'fresh' && !(path === '/api/files/raw' && k !== 'path')).sort(([a], [b]) => (a < b ? -1 : 1));
		return path + (q.length ? '?' + new URLSearchParams(q) : '');
	};
	const saved = (k) => (k && MAPA[k] ? `${BASE}/_demo/${MAPA[k]}` : null);

	const fold = (s) => (s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
	/** El buscador: todo lo que hay en la demo está en un índice y se filtra aquí */
	async function search(text, slow) {
		const q = fold(text.trim());
		if (q.length < 2) return { q: text, groups: [] };
		const index = await (await real(saved('/api/search'))).json();
		const groups = index[slow ? 'slow' : 'quick'].map((g) => ({ ...g, items: g.items.filter((i) => fold(`${i.title} ${i.sub ?? ''}`).includes(q)).slice(0, 6) }));
		return { q: text, groups: groups.filter((g) => g.items.length) };
	}

	window.fetch = async (input, init) => {
		const url = typeof input === 'string' ? input : (input.url ?? String(input));
		const method = (init?.method ?? input.method ?? 'GET').toUpperCase();
		const k = key(url);
		if (!k) return real(input, init);
		if (k.startsWith('/api/')) {
			if (method === 'POST' && k === '/api/assistant') return json(200, { job: 'demo' });
			if (method !== 'GET') return json(403, { message: 'Esto es una demo con datos de ejemplo: los cambios no se guardan' });
			if (k === '/api/assistant/jobs/demo') await new Promise((r) => setTimeout(r, 700));
			const p = new URLSearchParams(k.split('?')[1]);
			if (k.startsWith('/api/search?')) return json(200, await search(p.get('q') ?? '', p.has('slow')));
			if (k.startsWith('/api/mail?') && p.has('q')) {
				const { items, errors } = await (await real(saved(p.has('account') ? `/api/mail?account=${p.get('account')}` : '/api/mail'))).json();
				const q = fold(p.get('q'));
				return json(200, { errors, items: items.filter((i) => fold(`${i.subject} ${i.from.name}`).includes(q) && (!p.has('unread') || !i.seen)) });
			}
			const f = saved(k);
			return f ? real(f) : json(404, { message: 'Esto no está en la demo: necesita el servidor' });
		}
		if (k.includes('__data.json')) return real(saved(k) ?? `${BASE}${k.split('?')[0]}`);
		return real(input, init);
	};

	// Enlaces e imágenes que la web pinta con rutas desde la raíz
	const fix = (el) => {
		for (const at of ['href', 'src']) {
			const v = el.getAttribute?.(at);
			if (!v || v[0] !== '/' || v[1] === '/') continue;
			if (v.startsWith('/api/')) el.setAttribute(at, saved(key(v)) ?? '#');
			else if (!v.startsWith(BASE + '/')) el.setAttribute(at, BASE + v);
		}
	};
	// Las imágenes y los correos, antes de que el navegador los pida
	const set = Element.prototype.setAttribute;
	Element.prototype.setAttribute = function (name, value) {
		const v = name === 'src' ? String(value) : '';
		return set.call(this, name, v.startsWith('/api/') ? (saved(key(v)) ?? '#') : value);
	};
	new MutationObserver((list) => {
		for (const m of list) {
			if (m.type === 'attributes') fix(m.target);
			else for (const n of m.addedNodes) if (n.nodeType === 1) (fix(n), n.querySelectorAll('[href^="/"],[src^="/"]').forEach(fix));
		}
	}).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['href', 'src'] });
})();
