<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	import { goto, invalidateAll } from '$app/navigation';
	import { page } from '$app/state';
	import Icon from '#lib/components/Icon.svelte';
	import { api } from '#lib/api.ts';
	import { markdown } from '#lib/md.ts';
	import { ui } from '#lib/ui.svelte.ts';
	import type { TreeNode } from '#lib/server/cerebro-lector.ts';

	let { data } = $props();

	type Note = { path: string; fm: Record<string, string | string[]>; body: string; mtime: number; backlinks: { path: string; text: string }[] };
	type Hit = { path: string; line: number; text: string };

	// ---- Qué se está viendo: ?nota=ruta o ?n=nombre de vínculo -------------------------------
	const notePath = $derived(page.url.searchParams.get('nota') ?? '');
	const noteName = $derived(page.url.searchParams.get('n') ?? '');
	let note = $state<Note | null>(null);
	let noteErr = $state('');
	let loadingNote = $state(false);

	$effect(() => {
		const p = notePath;
		const n = noteName;
		if (!p && !n) {
			note = null;
			noteErr = '';
			return;
		}
		loadingNote = true;
		noteErr = '';
		api<Note>(`/api/cerebro/note?${p ? `path=${encodeURIComponent(p)}` : `name=${encodeURIComponent(n)}`}`)
			.then((r) => {
				note = r;
				// Si se abrió por nombre, que la URL diga la ruta (para volver atrás y compartir)
				if (!p && r.path) goto(`?nota=${encodeURIComponent(r.path)}`, { replaceState: true });
			})
			.catch((e) => {
				note = null;
				noteErr = e instanceof Error ? e.message : String(e);
			})
			.finally(() => (loadingNote = false));
	});

	const open = (path: string) => goto(`?nota=${encodeURIComponent(path)}`);
	const home = () => goto('/cerebro');
	const wikiHref = (target: string) => `?n=${encodeURIComponent(target.split('#')[0].trim())}`;
	const render = (src: string) => markdown(src, { wiki: wikiHref });

	// ---- Búsqueda ------------------------------------------------------------------------------
	let q = $state('');
	let hits = $state<Hit[] | null>(null);
	let searching = $state(false);
	let timer: ReturnType<typeof setTimeout> | undefined;
	function onSearch() {
		clearTimeout(timer);
		const v = q.trim();
		if (v.length < 2) {
			hits = null;
			return;
		}
		timer = setTimeout(async () => {
			searching = true;
			try {
				hits = (await api<{ hits: Hit[] }>(`/api/cerebro?q=${encodeURIComponent(v)}`)).hits;
			} catch (e) {
				ui.error(e);
			} finally {
				searching = false;
			}
		}, 250);
	}
	const grouped = $derived.by(() => {
		const m = new Map<string, Hit[]>();
		for (const h of hits ?? []) m.set(h.path, [...(m.get(h.path) ?? []), h]);
		return [...m.entries()];
	});

	// ---- Captura rápida ------------------------------------------------------------------------
	let capture = $state('');
	let saving = $state(false);
	async function apuntar(e: SubmitEvent) {
		e.preventDefault();
		const t = capture.trim();
		if (!t) return;
		saving = true;
		try {
			await api('/api/cerebro/capture', { method: 'POST', body: { text: t } });
			capture = '';
			ui.toast('Apuntado en el inbox');
			await invalidateAll();
		} catch (err) {
			ui.error(err);
		} finally {
			saving = false;
		}
	}

	// ---- Navegador ----------------------------------------------------------------------------
	let tab = $state<'wiki' | 'output'>('wiki');
	let openDirs = $state<Record<string, boolean>>({});
	const isOpen = (p: string, depth: number) => openDirs[p] ?? depth === 0;

	// ---- Proyectos ↔ notas ----------------------------------------------------------------------
	async function link(id: number, path: string) {
		try {
			await api('/api/cerebro/project', { method: 'PUT', body: { id, path: path || null } });
			await invalidateAll();
		} catch (e) {
			ui.error(e);
		}
	}
	const pct = (d: number, t: number) => (t ? Math.round((d / t) * 100) : 0);

	// ---- Bibliotecario --------------------------------------------------------------------------
	type Lib = {
		status: 'idle' | 'running' | 'done' | 'error';
		error?: string;
		started?: number;
		progress?: { steps?: unknown[]; now?: string | null } | null;
		last: { at: number; ok: boolean; skipped?: boolean; summary?: string; newLines?: number; newFiles?: number; files: string[]; pending: string[]; error?: string | null } | null;
		settings: { enabled: boolean; time: string; model: string };
	};
	let lib = $state<Lib | null>(null);
	let libTimer: ReturnType<typeof setTimeout> | undefined;
	async function loadLib() {
		clearTimeout(libTimer);
		try {
			const was = lib?.status;
			lib = await api<Lib>('/api/cerebro/librarian');
			if (lib.status === 'running') libTimer = setTimeout(loadLib, 3000);
			else if (was === 'running') {
				// Acaba de terminar: que se vea lo nuevo (ahora, log, revisar…)
				setTimeout(async () => {
					lib = await api<Lib>('/api/cerebro/librarian').catch(() => lib);
					await invalidateAll();
				}, 2500);
			}
		} catch {
			/* sin taller: no se enseña */
		}
	}
	$effect(() => {
		loadLib();
		return () => clearTimeout(libTimer);
	});
	async function repasar() {
		try {
			await api('/api/cerebro/librarian', { method: 'POST', body: {} });
			ui.toast('El bibliotecario se pone a ello');
			setTimeout(loadLib, 800);
		} catch (e) {
			ui.error(e);
		}
	}
	async function parar() {
		await api('/api/cerebro/librarian', { method: 'DELETE' }).catch(() => {});
		setTimeout(loadLib, 800);
	}
	async function libSave(patch: Partial<Lib['settings']>) {
		try {
			const s = await api<Lib['settings']>('/api/cerebro/librarian', { method: 'PUT', body: patch });
			if (lib) lib.settings = s;
		} catch (e) {
			ui.error(e);
		}
	}
	const running = $derived(lib?.status === 'running');
	const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
	const mins = (ms: number) => Math.max(1, Math.round((Date.now() - ms) / 60_000));

	const when = (ms: number) => new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' }).format(ms);
	const fmList = (v: string | string[]) => (Array.isArray(v) ? v : [v]);
	const FM_SHOW = ['tipo', 'estado', 'actualizado', 'actualizada'];
	const crumbs = (p: string) => p.replace(/\.md$/i, '').split('/');
</script>

<svelte:head><title>Cerebro</title></svelte:head>

{#snippet treeView(nodes: TreeNode[], depth: number)}
	<ul class="tree" class:sub={depth > 0}>
		{#each nodes as n (n.path)}
			<li>
				{#if n.dir}
					<button class="tn dir" onclick={() => (openDirs[n.path] = !isOpen(n.path, depth))} aria-expanded={isOpen(n.path, depth)}>
						<span class="chev" class:on={isOpen(n.path, depth)}><Icon name="next" size={12} /></span>
						<span translate="no">{n.name}</span>
						<span class="tiny muted">{n.children?.length ?? 0}</span>
					</button>
					{#if isOpen(n.path, depth) && n.children?.length}
						{@render treeView(n.children, depth + 1)}
					{/if}
				{:else}
					<button class="tn file" class:cur={note?.path === n.path} onclick={() => open(n.path)}>
						<Icon name="file" size={13} /><span translate="no">{n.name}</span>
					</button>
				{/if}
			</li>
		{/each}
	</ul>
{/snippet}

<div class="page">
	<header class="head">
		<div>
			<h1>Cerebro</h1>
			<p class="muted small">Tu vault de Obsidian: la memoria común de tus IAs. El wiki lo ordena el bibliotecario cada noche.</p>
		</div>
		<div class="tools">
			<label class="search">
				<Icon name="search" size={15} />
				<input class="input" type="search" placeholder="Buscar en todo el cerebro" bind:value={q} oninput={onSearch} />
			</label>
			{#if lib && lib.status !== 'error'}
				<button class="btn btn-soft btn-sm" onclick={repasar} disabled={running}><Icon name="sparkle" size={14} />{running ? 'Repasando…' : 'Repasar ahora'}</button>
			{/if}
			<form class="cap" onsubmit={apuntar}>
				<input class="input" placeholder="Apuntar algo en el inbox…" bind:value={capture} maxlength="1200" />
				<button class="btn btn-dark btn-sm" disabled={saving || !capture.trim()}><Icon name="plus" size={14} />Apuntar</button>
			</form>
		</div>
	</header>

	{#if data.conflicts.files.length || data.conflicts.hidden}
		<section class="card alert bad">
			<h2 class="card-title"><Icon name="warning" size={16} />Conflictos de Syncthing</h2>
			<p class="small muted">Se cambió lo mismo en el Mac y en el servidor a la vez. Ábrelos en Obsidian, quédate con lo bueno y borra la copia «sync-conflict».</p>
			<ul class="plain">
				{#each data.conflicts.files as c}<li class="mono small" translate="no">{c}</li>{/each}
				{#if data.conflicts.hidden}<li class="small muted">{data.conflicts.hidden === 1 ? 'Uno más' : `${data.conflicts.hidden} más`} en notas privadas o en raw/: míralo en Obsidian.</li>{/if}
			</ul>
		</section>
	{/if}
	{#if data.revisar.length}
		<section class="card alert warn">
			<div class="row-head">
				<h2 class="card-title"><Icon name="bell" size={16} />Para revisar <span class="count">{data.revisar.length}</span></h2>
				<button class="link" onclick={() => open('wiki/revisar.md')}>Abrir revisar.md</button>
			</div>
			<ul class="plain rv">
				{#each data.revisar.slice(0, 6) as r}<li class="small" translate="no">{@html render(r)}</li>{/each}
			</ul>
			{#if data.revisar.length > 6}<p class="tiny muted">… y {data.revisar.length - 6} más.</p>{/if}
		</section>
	{/if}

	<div class="layout">
		<main class="main">
			{#if hits !== null}
				<section class="card">
					<div class="row-head">
						<h2 class="card-title">Resultados <span class="count">{hits.length}</span></h2>
						<button class="link" onclick={() => ((q = ''), (hits = null))}>Cerrar</button>
					</div>
					{#if searching}<p class="small muted">Buscando…</p>{/if}
					{#if !hits.length && !searching}<p class="small muted">No hay nada con «{q}».</p>{/if}
					{#each grouped as [path, list] (path)}
						<div class="hit">
							<button class="link hp" onclick={() => open(path)} translate="no">{path}</button>
							{#each list.slice(0, 4) as h}
								<p class="small hl" translate="no"><span class="ln">{h.line}</span>{h.text}</p>
							{/each}
						</div>
					{/each}
				</section>
			{:else if notePath || noteName}
				<section class="card reader">
					<div class="row-head">
						<nav class="crumbs small muted" aria-label="Ruta">
							<button class="link" onclick={home}>Cerebro</button>
							{#if note}{#each crumbs(note.path) as c, i}<span>/</span><span class:last={i === crumbs(note.path).length - 1} translate="no">{c}</span>{/each}{/if}
						</nav>
						<button class="btn btn-ghost btn-sm" onclick={home}><Icon name="back" size={14} />Volver</button>
					</div>
					{#if loadingNote && !note}
						<p class="small muted">Abriendo…</p>
					{:else if noteErr}
						<p class="small err">{noteErr}</p>
					{:else if note}
						{@const chips = Object.entries(note.fm).filter(([k]) => FM_SHOW.includes(k))}
						{#if chips.length || note.fm.aliases || note.fm.fuentes}
							<div class="fm">
								{#each chips as [k, v]}<span class="chip"><b>{k}</b> <span translate="no">{fmList(v).join(', ')}</span></span>{/each}
								{#if note.fm.aliases}<span class="chip"><b>alias</b> <span translate="no">{fmList(note.fm.aliases).join(', ')}</span></span>{/if}
								{#if note.fm.fuentes}<span class="chip"><b>fuentes</b> <span translate="no">{fmList(note.fm.fuentes).join(', ')}</span></span>{/if}
							</div>
						{/if}
						<article class="md" translate="no">{@html render(note.body)}</article>
						<p class="tiny muted">Cambiada el {when(note.mtime)}</p>
						{#if note.backlinks.length}
							<div class="back">
								<h3 class="small">Enlazan aquí <span class="count">{note.backlinks.length}</span></h3>
								<ul class="plain">
									{#each note.backlinks as b}
										<li>
											<button class="link small" onclick={() => open(b.path)} translate="no">{b.path.replace(/\.md$/i, '')}</button>
											<p class="tiny muted bl" translate="no">{b.text}</p>
										</li>
									{/each}
								</ul>
							</div>
						{/if}
					{/if}
				</section>
			{:else}
				<section class="card ahora">
					<div class="row-head">
						<h2 class="card-title">Ahora</h2>
						{#if data.ahora}<button class="link" onclick={() => open('wiki/ahora.md')}>Abrir</button>{/if}
					</div>
					{#if data.ahora}
						<article class="md" translate="no">{@html render(data.ahora.body)}</article>
					{:else}
						<p class="small muted">Todavía no hay <span class="mono">wiki/ahora.md</span>. Lo crea el bibliotecario en su primera pasada.</p>
					{/if}
				</section>

				{#if data.projects.length}
					<section class="card">
						<h2 class="card-title">Proyectos</h2>
						<ul class="plain projects">
							{#each data.projects as p (p.id)}
								<li>
									<div class="pt">
										<a class="pname" href="/proyectos/{p.id}" translate="no">{p.title}</a>
										{#if p.total}
											<span class="bar" title="{p.done} de {p.total} pasos"><span style="width: {pct(p.done, p.total)}%"></span></span>
											<span class="tiny muted num">{p.done}/{p.total}</span>
										{/if}
									</div>
									<div class="pn">
										{#if p.note}
											<button class="link small" onclick={() => open(p.note!.path)}><Icon name="file" size={12} /><span translate="no">{p.note.title}</span></button>
											{#if p.note.estado}<span class="chip tiny" translate="no">{p.note.estado}</span>{/if}
											{#if p.note.auto}<span class="tiny muted">por nombre</span>{/if}
										{:else}
											<span class="tiny muted">Sin nota en wiki/proyectos</span>
										{/if}
										{#if data.projectNotes.length}
											<select class="input sel" aria-label="Nota del proyecto" value={p.note && !p.note.auto ? p.note.path : ''} onchange={(e) => link(p.id, e.currentTarget.value)}>
												<option value="">{p.note?.auto ? 'Automática' : 'Elegir nota…'}</option>
												{#each data.projectNotes as n (n.path)}<option value={n.path}>{n.title}</option>{/each}
											</select>
										{/if}
									</div>
								</li>
							{/each}
						</ul>
					</section>
				{/if}

				<section class="card">
					<div class="row-head">
						<h2 class="card-title">Últimos cambios</h2>
						<button class="link" onclick={() => open('wiki/log.md')}>Abrir log.md</button>
					</div>
					{#if data.log.length}
						<ol class="plain log">
							{#each data.log as e}
								<li>
									<p class="small lt" translate="no">{e.title}</p>
									{#each e.lines.slice(0, 5) as l}<div class="tiny muted md ll" translate="no">{@html render(l.replace(/^[-*]\s+/, ''))}</div>{/each}
									{#if e.lines.length > 5}<p class="tiny muted">… y {e.lines.length - 5} más</p>{/if}
								</li>
							{/each}
						</ol>
					{:else}
						<p class="small muted">El registro está vacío.</p>
					{/if}
				</section>
			{/if}
		</main>

		<aside class="side">
			{#if lib && lib.status !== 'error'}
				<section class="card libcard">
					<h2 class="card-title">Bibliotecario</h2>
					{#if running}
						<p class="small"><span class="dot"></span>Trabajando desde hace {mins(lib.started ?? Date.now())} min{lib.progress?.steps?.length ? ` · ${lib.progress.steps.length} pasos` : ''}</p>
						{#if lib.progress?.now}<p class="tiny muted" translate="no">{lib.progress.now}</p>{/if}
						<button class="link" onclick={parar}>Parar</button>
					{:else if lib.last}
						<p class="tiny muted">Última pasada: {when(lib.last.at)}{lib.last.ok ? '' : ' · no terminó'}</p>
						{#if lib.last.ok && !lib.last.skipped}
							<p class="tiny muted">{plural(lib.last.newLines ?? 0, 'línea nueva', 'líneas nuevas')} · {plural(lib.last.newFiles ?? 0, 'archivo nuevo', 'archivos nuevos')} · {plural(lib.last.files.length, 'archivo cambiado', 'archivos cambiados')}</p>
						{/if}
						{#if lib.last.summary}<div class="small md libsum" translate="no">{@html render(lib.last.summary)}</div>{/if}
						{#if lib.last.error}<p class="small err">{lib.last.error}</p>{/if}
					{:else}
						<p class="small muted">Todavía no ha pasado. La primera vez, además, convierte tus notas al formato de AGENTS.md.</p>
					{/if}
					<div class="libset">
						<label class="row">
							<input type="checkbox" checked={lib.settings.enabled} onchange={(e) => libSave({ enabled: e.currentTarget.checked })} />
							<span class="small">Cada noche a las</span>
						</label>
						<input class="input time" type="time" value={lib.settings.time} disabled={!lib.settings.enabled} onchange={(e) => libSave({ time: e.currentTarget.value })} />
						<select class="input sel" value={lib.settings.model} onchange={(e) => libSave({ model: e.currentTarget.value })} aria-label="Modelo">
							<option value="sonnet">Sonnet</option>
							<option value="opus">Opus</option>
							<option value="haiku">Haiku</option>
						</select>
					</div>
				</section>
			{/if}

			<section class="card nav">
				<div class="seg">
					<button aria-pressed={tab === 'wiki'} onclick={() => (tab = 'wiki')}>Wiki</button>
					<button aria-pressed={tab === 'output'} onclick={() => (tab = 'output')}>Output</button>
				</div>
				{#if data.trees[tab].length}
					{@render treeView(data.trees[tab], 0)}
				{:else}
					<p class="small muted">Vacío.</p>
				{/if}
			</section>

			<section class="card">
				<h2 class="card-title">Inbox</h2>
				{#if data.inbox.length}
					<ul class="plain inbox">
						{#each data.inbox as i}
							<li>
								<span class="tiny muted"><span class="agent" translate="no">{i.agent}</span> · {i.when.slice(8, 10)}/{i.when.slice(5, 7)} {i.when.slice(11)}</span>
								<p class="small" translate="no">{i.text}</p>
							</li>
						{/each}
					</ul>
				{:else}
					<p class="small muted">Nada apuntado este mes.</p>
				{/if}
			</section>

		</aside>
	</div>
</div>

<style>
	.page {
		display: grid;
		gap: 16px;
		max-width: 1160px;
		margin: 0 auto;
		min-width: 0;
	}
	.head {
		display: flex;
		justify-content: space-between;
		align-items: flex-end;
		gap: 16px;
		flex-wrap: wrap;
	}
	h1 {
		margin: 0 0 2px;
		font-size: 24px;
	}
	.head p {
		margin: 0;
	}
	.tools {
		display: flex;
		gap: 10px;
		flex-wrap: wrap;
		flex: 1;
		justify-content: flex-end;
		min-width: 0;
	}
	.search {
		position: relative;
		flex: 1 1 220px;
		max-width: 320px;
		display: flex;
		align-items: center;
	}
	.search :global(svg) {
		position: absolute;
		left: 12px;
		color: var(--muted);
		pointer-events: none;
	}
	.search .input {
		padding-left: 34px;
		width: 100%;
	}
	.cap {
		display: flex;
		gap: 8px;
		flex: 1 1 300px;
		max-width: 440px;
		min-width: 0;
	}
	.cap .input {
		flex: 1;
		min-width: 0;
	}
	.layout {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 320px;
		gap: 16px;
		align-items: start;
	}
	.main,
	.side {
		display: grid;
		gap: 16px;
		min-width: 0;
	}
	.card {
		min-width: 0;
	}
	.row-head {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 10px;
		margin-bottom: 10px;
	}
	.row-head .card-title {
		margin: 0;
	}
	.card-title {
		display: flex;
		align-items: center;
		gap: 8px;
		margin: 0 0 10px;
	}
	.count {
		font-size: 12px;
		color: var(--muted);
		font-weight: 500;
	}
	.link {
		background: none;
		border: 0;
		padding: 0;
		color: var(--link);
		font: inherit;
		font-size: 13px;
		cursor: pointer;
		display: inline-flex;
		align-items: center;
		gap: 5px;
		text-align: left;
		min-width: 0;
	}
	.plain {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		gap: 8px;
	}
	.alert.bad {
		border-color: var(--danger);
	}
	.alert.warn {
		border-color: #c98a00;
	}
	.alert p {
		margin: 0 0 8px;
	}
	.rv li {
		padding-left: 12px;
		border-left: 2px solid var(--line);
	}
	.rv :global(p) {
		margin: 0;
	}
	/* Lectura de notas */
	.md {
		line-height: 1.6;
		overflow-wrap: anywhere;
	}
	.md :global(h1) {
		font-size: 22px;
		margin: 0 0 12px;
	}
	.md :global(h2) {
		font-size: 17px;
		margin: 20px 0 8px;
	}
	.md :global(h3) {
		font-size: 15px;
		margin: 16px 0 6px;
	}
	.md :global(p) {
		margin: 0 0 10px;
	}
	.md :global(ul),
	.md :global(ol) {
		margin: 0 0 10px;
		padding-left: 22px;
	}
	.md :global(table) {
		border-collapse: collapse;
		font-size: 13px;
		margin: 0 0 12px;
		display: block;
		overflow-x: auto;
		max-width: 100%;
	}
	.md :global(th),
	.md :global(td) {
		border: 1px solid var(--line);
		padding: 6px 8px;
		text-align: left;
		vertical-align: top;
	}
	.md :global(code) {
		font-size: 12.5px;
		background: var(--card-2, rgba(127, 127, 127, 0.12));
		padding: 1px 5px;
		border-radius: 6px;
	}
	.md :global(pre) {
		overflow-x: auto;
		padding: 10px 12px;
		border-radius: 10px;
		background: var(--card-2, rgba(127, 127, 127, 0.12));
	}
	.md :global(blockquote) {
		margin: 0 0 10px;
		padding-left: 12px;
		border-left: 3px solid var(--line);
		color: var(--muted);
	}
	.md :global(a.wikilink) {
		color: var(--link);
		text-decoration: none;
		border-bottom: 1px dashed currentColor;
	}
	.md :global(.wikilink.broken) {
		color: var(--muted);
		text-decoration: line-through;
	}
	.reader .crumbs {
		display: flex;
		gap: 6px;
		flex-wrap: wrap;
		align-items: center;
		min-width: 0;
	}
	.crumbs .last {
		color: var(--ink);
		font-weight: 600;
	}
	.fm {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
		margin-bottom: 14px;
	}
	.chip {
		font-size: 12px;
		padding: 3px 9px;
		border-radius: 999px;
		background: var(--card-2, rgba(127, 127, 127, 0.12));
		border: 1px solid var(--line-soft, var(--line));
		max-width: 100%;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.chip b {
		font-weight: 600;
		color: var(--muted);
	}
	.back {
		margin-top: 18px;
		padding-top: 14px;
		border-top: 1px solid var(--line);
	}
	.back h3 {
		margin: 0 0 8px;
	}
	.bl {
		margin: 2px 0 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	/* Búsqueda */
	.hit {
		padding: 10px 0;
		border-top: 1px solid var(--line);
		display: grid;
		gap: 4px;
	}
	.hp {
		font-weight: 600;
	}
	.hl {
		margin: 0;
		display: flex;
		gap: 8px;
		overflow-wrap: anywhere;
	}
	.ln {
		color: var(--muted);
		font-variant-numeric: tabular-nums;
		min-width: 28px;
		text-align: right;
		font-size: 12px;
	}
	/* Proyectos */
	.projects li {
		padding: 10px 0;
		border-top: 1px solid var(--line);
		display: grid;
		gap: 6px;
	}
	.projects li:first-child {
		border-top: 0;
		padding-top: 0;
	}
	.pt {
		display: flex;
		align-items: center;
		gap: 10px;
		min-width: 0;
	}
	.pname {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		color: var(--ink);
		text-decoration: none;
		font-weight: 500;
		font-size: 14px;
	}
	.bar {
		width: 90px;
		height: 6px;
		border-radius: 999px;
		background: var(--line);
		overflow: hidden;
		flex: none;
	}
	.bar span {
		display: block;
		height: 100%;
		background: var(--ink);
		border-radius: 999px;
	}
	.num {
		font-variant-numeric: tabular-nums;
		min-width: 34px;
		text-align: right;
	}
	.pn {
		display: flex;
		align-items: center;
		gap: 8px;
		flex-wrap: wrap;
	}
	.sel {
		margin-left: auto;
		font-size: 12px;
		padding: 4px 8px;
		max-width: 190px;
		height: auto;
	}
	/* Registro */
	.log li {
		padding-left: 12px;
		border-left: 2px solid var(--line);
	}
	.lt {
		margin: 0 0 4px;
		font-weight: 600;
	}
	.ll :global(p) {
		margin: 0;
	}
	/* Lateral */
	.nav .seg {
		margin-bottom: 10px;
	}
	.tree {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.tree.sub {
		padding-left: 14px;
		border-left: 1px solid var(--line);
		margin-left: 7px;
	}
	.tn {
		display: flex;
		align-items: center;
		gap: 6px;
		width: 100%;
		background: none;
		border: 0;
		padding: 5px 6px;
		border-radius: 8px;
		color: var(--ink);
		font: inherit;
		font-size: 13px;
		cursor: pointer;
		text-align: left;
		min-width: 0;
	}
	.tn span:not(.chev):not(.tiny) {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		flex: 1;
	}
	.tn:hover {
		background: var(--card-2, rgba(127, 127, 127, 0.1));
	}
	.tn.cur {
		background: var(--ink);
		color: var(--bg);
	}
	.tn.dir {
		font-weight: 600;
	}
	.chev {
		display: inline-grid;
		transition: transform 0.15s;
		color: var(--muted);
	}
	.chev.on {
		transform: rotate(90deg);
	}
	.inbox li p {
		margin: 2px 0 0;
		overflow-wrap: anywhere;
	}
	.agent {
		text-transform: uppercase;
		letter-spacing: 0.04em;
		font-weight: 600;
	}
	.err {
		color: var(--danger);
	}
	@media (max-width: 900px) {
		.layout {
			grid-template-columns: minmax(0, 1fr);
		}
		.search,
		.cap {
			max-width: none;
		}
	}
	.libcard p {
		margin: 0 0 6px;
	}
	.libsum {
		margin: 6px 0;
		padding: 8px 10px;
		border-radius: 10px;
		background: var(--card-2, rgba(127, 127, 127, 0.1));
	}
	.libsum :global(p) {
		margin: 0 0 4px;
	}
	.libset {
		display: flex;
		align-items: center;
		gap: 8px;
		flex-wrap: wrap;
		margin-top: 10px;
		padding-top: 10px;
		border-top: 1px solid var(--line);
	}
	.libset .row {
		display: flex;
		align-items: center;
		gap: 6px;
	}
	.libset .time {
		width: 110px;
		padding: 4px 8px;
		font-size: 13px;
	}
	.libset .sel {
		margin-left: 0;
	}
	.dot {
		display: inline-block;
		width: 8px;
		height: 8px;
		border-radius: 50%;
		background: var(--accent, #c6f432);
		margin-right: 6px;
		animation: pulse 1.2s ease-in-out infinite;
	}
	@keyframes pulse {
		50% {
			opacity: 0.3;
		}
	}
</style>
