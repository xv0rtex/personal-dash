<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	import { goto, invalidateAll } from '$app/navigation';
	import { page } from '$app/state';
	import { onMount } from 'svelte';
	import Icon from '#lib/components/Icon.svelte';
	import { api } from '#lib/api.ts';
	import { ui } from '#lib/ui.svelte.ts';
	import { claudePath, fileDate, fileHref, fileSize, KIND_ICON, parentOf, rawUrl, type Entry } from '#lib/files.ts';
	import Crumbs from './Crumbs.svelte';
	import Prompt, { type PromptSpec } from './Prompt.svelte';
	import TrashDialog from './TrashDialog.svelte';
	import { askClaude, copyClaudePath, moveSpec, newFolderSpec, newNoteSpec, renameSpec, trashSpec } from './ops.ts';
	import { droppedFiles, pickedFiles, uploads } from './uploads.svelte.ts';

	let { dir, entries }: { dir: Entry; entries: Entry[] } = $props();

	let filter = $state('');
	let view = $state<'list' | 'grid'>('list');
	let selected = $state<string[]>([]);
	let prompt = $state<PromptSpec | null>(null);
	let trashOpen = $state(false);
	let menuFor = $state<string | null>(null);
	let menuUp = $state(false);
	let moreOpen = $state(false);
	let results = $state<Entry[] | null>(null);
	let searching = $state(false);
	let dragging = $state(0);
	let fileInput: HTMLInputElement | undefined = $state();
	let folderInput: HTMLInputElement | undefined = $state();

	const hidden = $derived(page.url.searchParams.get('ocultos') === '1');
	const norm = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
	const shown = $derived(filter.trim() ? entries.filter((e) => norm(e.name).includes(norm(filter.trim()))) : entries);
	const list = $derived(results ?? shown);
	const byPath = $derived(new Map(list.map((e) => [e.path, e])));
	const picked = $derived(selected.map((p) => byPath.get(p)).filter((e): e is Entry => !!e));
	const counts = $derived({ dirs: entries.filter((e) => e.kind === 'dir').length, files: entries.filter((e) => e.kind !== 'dir').length });

	onMount(() => {
		try {
			const v = localStorage.getItem('archivos.vista');
			if (v === 'grid' || v === 'list') view = v;
		} catch {
			/* sin almacenamiento */
		}
	});

	// Al cambiar de carpeta: sin selección ni búsqueda
	let lastDir = '';
	$effect(() => {
		if (dir.path !== lastDir) {
			lastDir = dir.path;
			selected = [];
			results = null;
			filter = '';
		}
	});

	function setView(v: 'list' | 'grid') {
		view = v;
		try {
			localStorage.setItem('archivos.vista', v);
		} catch {
			/* nada */
		}
	}

	function toggle(path: string) {
		selected = selected.includes(path) ? selected.filter((p) => p !== path) : [...selected, path];
	}

	async function searchAll() {
		const q = filter.trim();
		if (!q) return;
		searching = true;
		try {
			results = (await api<{ results: Entry[] }>(`/api/files?q=${encodeURIComponent(q)}&path=${encodeURIComponent(dir.path)}`)).results;
		} catch (e) {
			ui.error(e);
		} finally {
			searching = false;
		}
	}

	function onFilterKey(e: KeyboardEvent) {
		if (e.key === 'Enter') {
			e.preventDefault();
			searchAll();
		} else if (e.key === 'Escape') {
			filter = '';
			results = null;
		}
	}

	function onPick(e: Event, folder = false) {
		const input = e.currentTarget as HTMLInputElement;
		if (!input.files?.length) return;
		uploads.add(folder ? pickedFiles(input.files, dir.path) : [...input.files].map((file) => ({ file, dir: dir.path })));
		input.value = '';
	}

	const hasFiles = (e: DragEvent) => [...(e.dataTransfer?.types ?? [])].includes('Files');
	function onDragEnter(e: DragEvent) {
		if (!hasFiles(e)) return;
		e.preventDefault();
		dragging++;
	}
	function onDragOver(e: DragEvent) {
		if (!hasFiles(e)) return;
		e.preventDefault();
		if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
	}
	async function onDrop(e: DragEvent) {
		if (!hasFiles(e) || !e.dataTransfer) return;
		e.preventDefault();
		dragging = 0;
		try {
			const items = await droppedFiles(e.dataTransfer, dir.path);
			if (items.length) uploads.add(items);
		} catch (err) {
			ui.error(err);
		}
	}

	// Pegar (Cmd+V) una captura o archivos: se suben aquí
	function onPaste(e: ClipboardEvent) {
		const t = e.target as HTMLElement | null;
		if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
		const files = [...(e.clipboardData?.files ?? [])];
		if (!files.length) return;
		e.preventDefault();
		const stamp = new Date().toLocaleString('sv-SE', { timeZone: 'Europe/Madrid' }).replace(' ', '_').replace(/:/g, '.');
		uploads.add(files.map((f) => ({ file: f.name === 'image.png' ? new File([f], `Captura ${stamp}.png`, { type: f.type }) : f, dir: dir.path })));
	}

	function open(e: Entry) {
		goto(fileHref(e.path));
	}

	const where = (e: Entry) => (results ? claudePath(parentOf(e.path)) : '');
	const meta = (e: Entry) => (e.kind === 'dir' ? (e.items === 1 ? '1 elemento' : `${e.items ?? 0} elementos`) : fileSize(e.size));
</script>

<svelte:window
	onclick={() => {
		menuFor = null;
		moreOpen = false;
	}}
	onpaste={onPaste}
/>

<div
	class="browser"
	class:dragging={dragging > 0}
	role="region"
	aria-label="Archivos"
	ondragenter={onDragEnter}
	ondragover={onDragOver}
	ondragleave={() => (dragging = Math.max(0, dragging - 1))}
	ondrop={onDrop}
>
	<div class="head">
		<div class="titles">
			<Crumbs path={dir.path} />
			<h1 class="serif">{dir.path ? dir.name : 'Archivos'}</h1>
			<p class="sub">
				{#if !entries.length}Vacía{:else}{[counts.dirs ? `${counts.dirs} ${counts.dirs === 1 ? 'carpeta' : 'carpetas'}` : '', counts.files ? `${counts.files} ${counts.files === 1 ? 'archivo' : 'archivos'}` : ''].filter(Boolean).join(' · ')}{/if}
				{#if !dir.path}· la carpeta Dash, la misma que en tu Mac{/if}
			</p>
		</div>
		<div class="head-acts">
			<button class="btn" onclick={() => (prompt = newNoteSpec(dir.path))}><Icon name="file-text" size={16} /><span class="nl">Nota</span></button>
			<button class="btn" onclick={() => (prompt = newFolderSpec(dir.path))}><Icon name="folder-plus" size={16} /><span class="nl">Carpeta</span></button>
			<button class="btn btn-dark" onclick={() => fileInput?.click()}><Icon name="upload" size={16} /><span class="nl">Subir</span></button>
			<div class="more-wrap">
				<button
					class="btn btn-icon"
					aria-label="Más opciones"
					aria-expanded={moreOpen}
					onclick={(e) => {
						e.stopPropagation();
						moreOpen = !moreOpen;
						menuFor = null;
					}}><Icon name="more" /></button
				>
				{#if moreOpen}
					<div class="menu" role="menu">
						<button role="menuitem" onclick={() => folderInput?.click()}><Icon name="upload" size={16} />Subir una carpeta</button>
						<a role="menuitem" href={hidden ? fileHref(dir.path) : `${fileHref(dir.path)}?ocultos=1`}><Icon name={hidden ? 'eye-off' : 'eye'} size={16} />{hidden ? 'Esconder' : 'Ver'} los ocultos</a>
						<button role="menuitem" onclick={() => copyClaudePath(dir.path)}><Icon name="copy" size={16} />Copiar la ruta para Claude</button>
						<button role="menuitem" onclick={() => askClaude(dir)}><Icon name="sparkle" size={16} />Preguntar a Claude</button>
						<button role="menuitem" onclick={() => (trashOpen = true)}><Icon name="trash" size={16} />Papelera</button>
					</div>
				{/if}
			</div>
			<input bind:this={fileInput} type="file" multiple hidden onchange={(e) => onPick(e)} />
			<input bind:this={folderInput} type="file" multiple hidden webkitdirectory onchange={(e) => onPick(e, true)} />
		</div>
	</div>

	<div class="bar">
		<label class="filter">
			<Icon name="search" size={16} />
			<span class="sr-only">Buscar</span>
			<input
				bind:value={filter}
				oninput={() => (results = null)}
				onkeydown={onFilterKey}
				placeholder={dir.path ? `Buscar en ${dir.name}…` : 'Buscar…'}
				autocomplete="off"
				spellcheck="false"
			/>
			{#if filter}
				<button class="clear" aria-label="Borrar búsqueda" onclick={() => ((filter = ''), (results = null))}><Icon name="close" size={14} /></button>
			{/if}
		</label>
		<div class="seg" role="group" aria-label="Vista">
			<button aria-pressed={view === 'list'} aria-label="Lista" onclick={() => setView('list')}><Icon name="list" size={16} /></button>
			<button aria-pressed={view === 'grid'} aria-label="Cuadrícula" onclick={() => setView('grid')}><Icon name="grid" size={16} /></button>
		</div>
	</div>

	{#if filter.trim() && !results}
		<button class="deep small" onclick={searchAll} disabled={searching}>
			<Icon name="search" size={14} />{searching ? 'Buscando…' : `Buscar «${filter.trim()}» también dentro de las subcarpetas`}<kbd>↵</kbd>
		</button>
	{:else if results}
		<p class="deep-head small muted">{results.length ? `${results.length} encontrados en ${claudePath(dir.path)} y sus subcarpetas` : 'Nada con ese nombre'}</p>
	{/if}

	{#if picked.length}
		<div class="selbar card">
			<span><strong>{picked.length}</strong> {picked.length === 1 ? 'seleccionado' : 'seleccionados'}</span>
			<button class="btn btn-sm btn-soft" onclick={() => (prompt = moveSpec(picked, () => ((selected = []), invalidateAll())))}><Icon name="move" size={14} />Mover</button>
			<button class="btn btn-sm btn-danger" onclick={() => (prompt = trashSpec(picked, () => ((selected = []), invalidateAll())))}><Icon name="trash" size={14} />Borrar</button>
			<button class="btn btn-sm btn-ghost" onclick={() => (selected = [])}>Quitar</button>
		</div>
	{/if}

	{#if !entries.length && !results}
		<div class="card empty">
			<Icon name="upload" size={26} />
			<strong>Carpeta vacía</strong>
			<p class="small muted">Arrastra aquí archivos o carpetas, pega una captura (⌘V) o crea una nota.</p>
		</div>
	{:else if !list.length}
		<p class="none small muted">{results ? '' : 'Nada con ese nombre en esta carpeta.'}</p>
	{:else if view === 'list'}
		<ul class="rows card">
			{#each list as e (e.path)}
				<li class:sel={selected.includes(e.path)}>
					<input class="check" type="checkbox" checked={selected.includes(e.path)} onchange={() => toggle(e.path)} aria-label="Seleccionar {e.name}" />
					<a class="row" href={fileHref(e.path)}>
						<span class="ico k-{e.kind}">
							{#if e.kind === 'image' && e.size < 25 * 1024 * 1024}
								<img src={rawUrl(e)} alt="" loading="lazy" decoding="async" />
							{:else}
								<Icon name={KIND_ICON[e.kind]} size={18} />
							{/if}
						</span>
						<span class="name">
							<span class="n" translate="no">{e.name}</span>
							<span class="m small muted">{#if where(e)}{where(e)} · {/if}{meta(e)} · {fileDate(e.mtime)}</span>
						</span>
						<span class="size small muted">{meta(e)}</span>
						<span class="date small muted">{fileDate(e.mtime)}</span>
					</a>
					{@render menu(e)}
				</li>
			{/each}
		</ul>
	{:else}
		<ul class="tiles">
			{#each list as e (e.path)}
				<li class="tile card" class:sel={selected.includes(e.path)}>
					<a href={fileHref(e.path)} class="thumb k-{e.kind}">
						{#if e.kind === 'image' && e.size < 25 * 1024 * 1024}
							<img src={rawUrl(e)} alt="" loading="lazy" decoding="async" />
						{:else}
							<Icon name={KIND_ICON[e.kind]} size={30} stroke={1.6} />
						{/if}
					</a>
					<div class="cap">
						<input class="check" type="checkbox" checked={selected.includes(e.path)} onchange={() => toggle(e.path)} aria-label="Seleccionar {e.name}" />
						<a class="tn" href={fileHref(e.path)} title={e.name} translate="no">{e.name}</a>
						{@render menu(e)}
					</div>
				</li>
			{/each}
		</ul>
	{/if}

	{#if dragging > 0}
		<div class="drop" aria-hidden="true"><Icon name="upload" size={30} /><span>Suelta para subir a {claudePath(dir.path)}</span></div>
	{/if}
</div>

{#snippet menu(e: Entry)}
	<div class="more-wrap">
		<button
			class="dots"
			aria-label="Opciones de {e.name}"
			aria-expanded={menuFor === e.path}
			onclick={(ev) => {
				ev.stopPropagation();
				moreOpen = false;
				// Cerca del final de la pantalla (o de la barra del móvil), el menú se abre hacia arriba
				menuUp = (ev.currentTarget as HTMLElement).getBoundingClientRect().bottom > innerHeight - 340;
				menuFor = menuFor === e.path ? null : e.path;
			}}><Icon name="more" size={18} /></button
		>
		{#if menuFor === e.path}
			<div class="menu" class:up={menuUp} role="menu">
				{#if e.kind === 'dir'}
					<button role="menuitem" onclick={() => open(e)}><Icon name="folder" size={16} />Abrir</button>
				{:else}
					<a role="menuitem" href={rawUrl(e, true)} download={e.name}><Icon name="download" size={16} />Descargar</a>
				{/if}
				<button role="menuitem" onclick={() => (prompt = renameSpec(e))}><Icon name="edit" size={16} />Renombrar</button>
				<button role="menuitem" onclick={() => (prompt = moveSpec([e]))}><Icon name="move" size={16} />Mover</button>
				<button role="menuitem" onclick={() => copyClaudePath(e.path)}><Icon name="copy" size={16} />Copiar la ruta para Claude</button>
				<button role="menuitem" onclick={() => askClaude(e)}><Icon name="sparkle" size={16} />Preguntar a Claude</button>
				<button role="menuitem" class="danger" onclick={() => (prompt = trashSpec([e]))}><Icon name="trash" size={16} />Borrar</button>
			</div>
		{/if}
	</div>
{/snippet}

{#if prompt}<Prompt spec={prompt} close={() => (prompt = null)} />{/if}
{#if trashOpen}<TrashDialog close={() => (trashOpen = false)} />{/if}

<style>
	.browser {
		position: relative;
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 16px;
		min-height: 60vh;
	}
	.head {
		display: flex;
		justify-content: space-between;
		align-items: flex-end;
		gap: 16px;
	}
	.titles {
		display: grid;
		gap: 6px;
		min-width: 0;
	}
	.titles :global(.crumbs) {
		margin-left: -7px;
	}
	h1 {
		margin: 0;
		font-size: 52px;
		line-height: 1;
		overflow-wrap: anywhere;
	}
	.sub {
		margin: 2px 0 0;
		color: var(--muted);
		font-size: 14px;
	}
	.head-acts {
		display: flex;
		align-items: center;
		gap: 8px;
		flex: none;
	}
	.bar {
		display: flex;
		gap: 10px;
		align-items: center;
	}
	.filter {
		flex: 1;
		display: flex;
		align-items: center;
		gap: 8px;
		height: 44px;
		padding: 0 14px;
		border-radius: 12px;
		background: var(--card);
		border: 1px solid var(--line);
		color: var(--muted);
	}
	.filter:focus-within {
		border-color: var(--ink);
	}
	.filter input {
		flex: 1;
		min-width: 0;
		border: 0;
		background: transparent;
		color: var(--ink);
		font: inherit;
		font-size: 15px;
		outline: none;
	}
	.clear {
		border: 0;
		background: var(--chip);
		color: var(--muted);
		border-radius: 999px;
		width: 24px;
		height: 24px;
		display: grid;
		place-items: center;
		cursor: pointer;
	}
	.seg button {
		display: grid;
		place-items: center;
		padding: 8px 10px;
	}
	.deep {
		justify-self: start;
		display: inline-flex;
		align-items: center;
		gap: 8px;
		border: 1px dashed var(--line);
		background: transparent;
		color: var(--ink);
		border-radius: 10px;
		padding: 8px 12px;
		margin-top: -6px;
		cursor: pointer;
	}
	.deep:hover {
		background: var(--chip);
	}
	kbd {
		font-family: var(--font-mono);
		font-size: 11px;
		color: var(--muted);
		border: 1px solid var(--line);
		border-radius: 5px;
		padding: 0 5px;
	}
	.deep-head {
		margin: -6px 0 0;
	}
	.selbar {
		position: sticky;
		top: 10px;
		z-index: 5;
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 8px 8px 8px 16px;
		box-shadow: var(--shadow-pop);
	}
	.selbar span {
		margin-right: auto;
		font-size: 14px;
	}
	.selbar .btn {
		gap: 6px;
	}
	.empty {
		display: grid;
		justify-items: center;
		gap: 6px;
		padding: 48px 20px;
		text-align: center;
		color: var(--muted);
		border: 1.5px dashed var(--line);
		background: transparent;
		box-shadow: none;
	}
	.empty strong {
		color: var(--ink);
	}
	.empty p,
	.none {
		margin: 0;
	}

	/* Lista */
	.rows {
		list-style: none;
		margin: 0;
		padding: 6px;
	}
	.rows li {
		display: flex;
		align-items: center;
		gap: 4px;
		padding-left: 10px;
		border-radius: 12px;
	}
	.rows li + li {
		box-shadow: 0 -1px 0 var(--line-soft);
	}
	.rows li:hover,
	.rows li.sel {
		background: var(--chip);
		box-shadow: none;
	}
	.rows li:hover + li,
	.rows li.sel + li {
		box-shadow: none;
	}
	.rows .check {
		width: 18px;
		height: 18px;
		opacity: 0.35;
	}
	.rows li:hover .check,
	.rows li.sel .check,
	.rows .check:focus-visible {
		opacity: 1;
	}
	.row {
		flex: 1;
		min-width: 0;
		display: grid;
		grid-template-columns: 40px minmax(0, 1fr) 90px 110px;
		align-items: center;
		gap: 12px;
		padding: 8px 6px;
		color: var(--ink);
		text-decoration: none;
	}
	.ico {
		width: 40px;
		height: 40px;
		border-radius: 10px;
		display: grid;
		place-items: center;
		background: var(--chip);
		color: var(--muted);
		overflow: hidden;
	}
	.ico img {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}
	.k-dir {
		background: var(--blue-bg);
		color: var(--blue-ink);
	}
	.k-markdown,
	.k-text {
		color: var(--ink);
	}
	.k-pdf {
		background: var(--danger-bg);
		color: var(--danger-ink);
	}
	.name {
		display: grid;
		min-width: 0;
	}
	.n {
		font-size: 15px;
		font-weight: 500;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.m {
		display: none;
	}
	.size {
		text-align: right;
		font-variant-numeric: tabular-nums;
	}
	.date {
		text-align: right;
		white-space: nowrap;
	}

	/* Cuadrícula */
	.tiles {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(170px, 1fr));
		gap: 12px;
	}
	.tile {
		padding: 0;
		overflow: visible;
		display: grid;
	}
	.tile.sel {
		outline: 2px solid var(--ink);
	}
	.thumb {
		aspect-ratio: 4 / 3;
		display: grid;
		place-items: center;
		background: var(--chip);
		color: var(--muted);
		border-radius: var(--radius-lg) var(--radius-lg) 0 0;
		overflow: hidden;
	}
	.thumb img {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}
	.cap {
		display: flex;
		align-items: center;
		gap: 6px;
		padding: 6px 4px 6px 10px;
		min-width: 0;
	}
	.cap .check {
		width: 16px;
		height: 16px;
	}
	.tn {
		flex: 1;
		min-width: 0;
		font-size: 13.5px;
		font-weight: 500;
		color: var(--ink);
		text-decoration: none;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	/* Menús */
	.more-wrap {
		position: relative;
		flex: none;
	}
	.dots {
		width: 36px;
		height: 36px;
		border: 0;
		border-radius: 10px;
		background: transparent;
		color: var(--muted);
		display: grid;
		place-items: center;
		cursor: pointer;
	}
	.dots:hover,
	.dots[aria-expanded='true'] {
		background: var(--card);
		color: var(--ink);
	}
	.menu {
		position: absolute;
		right: 0;
		top: calc(100% + 6px);
		z-index: 30;
		min-width: 240px;
		padding: 6px;
		border-radius: 14px;
		background: var(--card);
		border: 1px solid var(--line);
		box-shadow: var(--shadow-pop);
		display: grid;
	}
	.menu.up {
		top: auto;
		bottom: calc(100% + 6px);
	}
	.menu > :global(*) {
		display: flex;
		align-items: center;
		gap: 10px;
		border: 0;
		background: transparent;
		color: var(--ink);
		font: inherit;
		font-size: 14px;
		text-align: left;
		text-decoration: none;
		padding: 9px 10px;
		border-radius: 9px;
		cursor: pointer;
	}
	.menu > :global(*:hover) {
		background: var(--chip);
	}
	.menu .danger {
		color: var(--danger-ink);
	}

	.dragging::after {
		content: '';
		position: absolute;
		inset: -8px;
		border: 2px dashed var(--ink);
		border-radius: var(--radius-lg);
		pointer-events: none;
	}
	.drop {
		position: fixed;
		left: 50%;
		bottom: 40px;
		transform: translateX(-50%);
		z-index: 40;
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 14px 20px;
		border-radius: 999px;
		background: var(--pop-bg);
		color: var(--pop-text);
		box-shadow: var(--shadow-pop);
		pointer-events: none;
		font-weight: 500;
	}

	@media (max-width: 720px) {
		h1 {
			font-size: 40px;
		}
		.head {
			flex-direction: column;
			align-items: stretch;
		}
		.head-acts .btn:not(.btn-icon) {
			flex: 1;
		}
		.row {
			grid-template-columns: 40px minmax(0, 1fr);
		}
		.size,
		.date {
			display: none;
		}
		.m {
			display: block;
			overflow: hidden;
			text-overflow: ellipsis;
			white-space: nowrap;
		}
		.rows .check {
			display: none;
		}
		.rows li.sel .check {
			display: block;
		}
		.tiles {
			grid-template-columns: repeat(2, minmax(0, 1fr));
			gap: 10px;
		}
	}
	@media (max-width: 359px) {
		.head-acts .nl {
			display: none;
		}
	}
	@media (max-width: 430px) {
		.head-acts > .btn:not(.btn-icon) {
			padding: 0 12px;
		}
	}
</style>
