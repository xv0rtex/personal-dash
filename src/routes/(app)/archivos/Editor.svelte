<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	import { beforeNavigate } from '$app/navigation';
	import { onDestroy, onMount, tick } from 'svelte';
	import Icon from '#lib/components/Icon.svelte';
	import { markdown, toggleTask } from '#lib/md.ts';
	import { ui } from '#lib/ui.svelte.ts';
	import { fileDate, fileHref, joinPath, parentOf, rawUrl, resolveRel, type Entry } from '#lib/files.ts';

	// Editor de Markdown y texto. Se guarda solo (al dejar de escribir un segundo, con ⌘S o al
	// salir) y mira cada pocos segundos si ha cambiado en otro sitio (tu Mac, Claude…): si no
	// estabas tocando nada, se pone al día; si sí, te pregunta con qué versión quedarte.
	let { file, initial, onsaved }: { file: Entry; initial: string; onsaved?: (e: Entry) => void } = $props();

	// svelte-ignore state_referenced_locally
	let text = $state(initial);
	// svelte-ignore state_referenced_locally
	let saved = $state(initial);
	// svelte-ignore state_referenced_locally
	let base = $state(file.mtime);
	let status = $state<'saved' | 'saving' | 'conflict' | 'error'>('saved');
	let error = $state('');
	let savedAt = $state<number | null>(null);
	const dirty = $derived(text !== saved);
	const isMd = $derived(file.kind === 'markdown');

	type Mode = 'edit' | 'split' | 'view';
	let mode = $state<Mode>('split');
	let narrow = $state(false);
	let ta: HTMLTextAreaElement | undefined = $state();
	let preview: HTMLDivElement | undefined = $state();

	const dir = $derived(parentOf(file.path));
	const html = $derived(
		isMd
			? markdown(text, {
					tasks: true,
					link: (href) => {
						const p = resolveRel(dir, href);
						return p === null ? null : fileHref(p);
					},
					image: (src) => {
						const p = resolveRel(dir, src);
						return p === null ? null : `/api/files/raw?path=${encodeURIComponent(p)}`;
					}
				})
			: ''
	);
	const words = $derived((text.match(/[\p{L}\p{N}]+/gu) ?? []).length);

	onMount(() => {
		const mq = matchMedia('(max-width: 860px)');
		const set = () => (narrow = mq.matches);
		set();
		mq.addEventListener('change', set);
		let pref: string | null = null;
		try {
			pref = localStorage.getItem('archivos.modo');
		} catch {
			/* nada */
		}
		if (pref === 'edit' || pref === 'split' || pref === 'view') mode = pref;
		// Una nota recién creada (solo el título): a escribir
		else if (!text.replace(/^#.*\n*/, '').trim()) mode = 'split';
		if (narrow && mode === 'split') mode = text.trim().split('\n').length > 2 ? 'view' : 'edit';
		const t = setInterval(poll, 4000);
		const vis = () => document.visibilityState === 'visible' && poll();
		document.addEventListener('visibilitychange', vis);
		return () => {
			mq.removeEventListener('change', set);
			clearInterval(t);
			document.removeEventListener('visibilitychange', vis);
		};
	});

	const effective = $derived<Mode>(!isMd ? 'edit' : narrow && mode === 'split' ? 'edit' : mode);

	function setMode(m: Mode) {
		mode = m;
		try {
			localStorage.setItem('archivos.modo', m);
		} catch {
			/* nada */
		}
		if (m !== 'view') tick().then(() => ta?.focus());
	}

	// ---- Guardar ---------------------------------------------------------------------
	let timer: ReturnType<typeof setTimeout> | null = null;
	let inflight: Promise<void> | null = null;

	$effect(() => {
		// Al escribir: guardar a los 1,2 s sin tocar nada
		void text;
		if (!dirty || status === 'conflict') return;
		if (timer) clearTimeout(timer);
		timer = setTimeout(() => save(), 1200);
	});

	async function post(body: Record<string, unknown>) {
		const res = await fetch('/api/files', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), keepalive: JSON.stringify(body).length < 60_000 });
		const data = await res.json().catch(() => null);
		return { res, data };
	}

	async function save(force = false): Promise<void> {
		if (timer) clearTimeout(timer);
		timer = null;
		if (inflight) {
			await inflight;
			if (text === saved) return;
		}
		if (!force && (text === saved || status === 'conflict')) return;
		const snap = text;
		status = 'saving';
		inflight = (async () => {
			try {
				const { res, data } = await post({ op: 'write', path: file.path, text: snap, baseMtime: force ? undefined : base });
				if (res.status === 409) {
					status = 'conflict';
					return;
				}
				if (res.status === 401) {
					location.href = '/login';
					return;
				}
				if (!res.ok) throw new Error(data?.message ?? `Error ${res.status}`);
				saved = snap;
				base = data.entry.mtime;
				savedAt = Date.now();
				status = 'saved';
				error = '';
				onsaved?.(data.entry);
			} catch (e) {
				status = 'error';
				error = e instanceof Error ? e.message : String(e);
				// Se reintenta solo
				if (!timer) timer = setTimeout(() => save(), 5000);
			}
		})();
		await inflight;
		inflight = null;
	}

	async function poll() {
		if (document.visibilityState !== 'visible' || status === 'saving' || inflight) return;
		const b0 = base;
		try {
			const res = await fetch(`/api/files?meta=1&path=${encodeURIComponent(file.path)}`);
			if (!res.ok) return;
			const { entry } = (await res.json()) as { entry: Entry };
			// Si mientras tanto has guardado tú, lo que ha llegado es viejo
			if (base !== b0 || entry.mtime === base || inflight) return;
			if (dirty || status === 'conflict') {
				status = 'conflict';
				return;
			}
			await reload(true);
		} catch {
			/* sin red: ya se mirará */
		}
	}

	async function reload(quiet = false) {
		const res = await fetch(`/api/files?path=${encodeURIComponent(file.path)}`);
		const data = await res.json().catch(() => null);
		if (!res.ok || typeof data?.text !== 'string') {
			ui.error(data?.message ?? 'No he podido cargarlo');
			return;
		}
		const keep = ta && document.activeElement === ta ? [ta.selectionStart, ta.selectionEnd] : null;
		text = saved = data.text;
		base = data.entry.mtime;
		status = 'saved';
		onsaved?.(data.entry);
		if (keep) tick().then(() => ta?.setSelectionRange(Math.min(keep[0], text.length), Math.min(keep[1], text.length)));
		if (quiet) ui.toast('Actualizado: ha cambiado en otro sitio');
	}

	async function saveCopy() {
		const dot = file.name.lastIndexOf('.');
		const name = dot > 0 ? `${file.name.slice(0, dot)} (mi versión)${file.name.slice(dot)}` : `${file.name} (mi versión)`;
		const { res, data } = await post({ op: 'write', path: joinPath(dir, name), text, create: true });
		if (!res.ok) return ui.error(data?.message ?? 'No he podido guardar la copia');
		ui.toast(`Guardada aparte: ${data.entry.name}`);
		await reload();
	}

	beforeNavigate(() => {
		if (dirty && status !== 'conflict') save();
	});
	onDestroy(() => timer && clearTimeout(timer));

	function onBeforeUnload(e: BeforeUnloadEvent) {
		if (dirty) {
			save();
			e.preventDefault();
		}
	}

	// ---- Escribir ----------------------------------------------------------------------
	/** Mete texto donde está el cursor sin romper el deshacer del navegador */
	function insert(str: string, selStart?: number, selEnd?: number) {
		if (!ta) return;
		ta.focus();
		if (selStart !== undefined) ta.setSelectionRange(selStart, selEnd ?? selStart);
		if (!document.execCommand?.('insertText', false, str)) {
			ta.setRangeText(str, ta.selectionStart, ta.selectionEnd, 'end');
			text = ta.value;
		}
	}

	function wrap(before: string, after = before, placeholder = 'texto') {
		if (!ta) return;
		const { selectionStart: a, selectionEnd: b } = ta;
		const sel = text.slice(a, b) || placeholder;
		insert(before + sel + after, a, b);
		tick().then(() => ta?.setSelectionRange(a + before.length, a + before.length + sel.length));
	}

	/** Pone o quita un prefijo en las líneas seleccionadas («# », «- », «- [ ] ») */
	function prefix(p: string) {
		if (!ta) return;
		const a = text.lastIndexOf('\n', ta.selectionStart - 1) + 1;
		let b = text.indexOf('\n', ta.selectionEnd);
		if (b === -1) b = text.length;
		const lines = text.slice(a, b).split('\n');
		const strip = /^(#{1,6}\s+|[-*+]\s+\[[ xX]\]\s+|[-*+]\s+|\d+[.)]\s+)/;
		const all = lines.every((l) => l.startsWith(p));
		const out = lines.map((l) => (all ? l.slice(p.length) : p + l.replace(strip, ''))).join('\n');
		insert(out, a, b);
	}

	function onKey(e: KeyboardEvent) {
		if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
			e.preventDefault();
			save(status === 'error');
			return;
		}
		if (!isMd || !ta) return;
		if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'b') {
			e.preventDefault();
			wrap('**');
			return;
		}
		if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'i') {
			e.preventDefault();
			wrap('*');
			return;
		}
		// Intro en una lista: sigue la lista (o la acaba si el punto está vacío)
		if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && ta.selectionStart === ta.selectionEnd) {
			const pos = ta.selectionStart;
			const start = text.lastIndexOf('\n', pos - 1) + 1;
			const line = text.slice(start, pos);
			const m = line.match(/^(\s*)([-*+]|(\d+)([.)]))\s+(\[[ xX]\]\s+)?(.*)$/);
			if (!m) return;
			e.preventDefault();
			if (!m[6].trim()) {
				insert('', start, pos);
				return;
			}
			const marker = m[3] ? `${Number(m[3]) + 1}${m[4]}` : m[2];
			insert(`\n${m[1]}${marker} ${m[5] ? '[ ] ' : ''}`);
		}
		// Tab en una lista: sangrar / desangrar
		if (e.key === 'Tab' && /^\s*([-*+]|\d+[.)])\s/.test(text.slice(text.lastIndexOf('\n', ta.selectionStart - 1) + 1))) {
			e.preventDefault();
			const start = text.lastIndexOf('\n', ta.selectionStart - 1) + 1;
			const caret = ta.selectionStart;
			if (e.shiftKey) {
				const n = text.slice(start).match(/^ {1,2}/)?.[0].length ?? 0;
				if (n) {
					insert('', start, start + n);
					tick().then(() => ta?.setSelectionRange(caret - n, caret - n));
				}
			} else {
				insert('  ', start, start);
				tick().then(() => ta?.setSelectionRange(caret + 2, caret + 2));
			}
		}
	}

	// Marcar una casilla en la vista previa cambia el «[ ]» del texto
	function onPreviewClick(e: MouseEvent) {
		const t = e.target as HTMLElement;
		if (t instanceof HTMLInputElement && t.dataset.task !== undefined) {
			e.preventDefault();
			text = toggleTask(text, Number(t.dataset.task));
		}
	}

	// En dividido, la vista previa sigue al editor
	function syncScroll() {
		if (effective !== 'split' || !ta || !preview) return;
		const r = ta.scrollTop / Math.max(1, ta.scrollHeight - ta.clientHeight);
		preview.scrollTop = r * (preview.scrollHeight - preview.clientHeight);
	}

	const statusText = $derived(
		status === 'saving'
			? 'Guardando…'
			: status === 'error'
				? `No se ha guardado: ${error}`
				: dirty
					? 'Sin guardar'
					: savedAt
						? `Guardado ${fileDate(savedAt)}`
						: 'Guardado'
	);
</script>

<svelte:window onbeforeunload={onBeforeUnload} />

{#if status === 'conflict'}
	<div class="conflict card" role="alert">
		<Icon name="warning" size={18} />
		<p><strong>Ha cambiado en otro sitio</strong> (en tu Mac o lo ha tocado Claude) mientras lo editabas. ¿Con cuál te quedas?</p>
		<div class="c-acts">
			<button class="btn btn-sm btn-dark" onclick={() => save(true)}>La mía</button>
			<button class="btn btn-sm btn-soft" onclick={() => reload()}>La otra</button>
			<button class="btn btn-sm btn-ghost" onclick={saveCopy}>Guardar la mía aparte</button>
		</div>
	</div>
{/if}

<div class="ed card" class:split={effective === 'split'}>
	<div class="tools">
		{#if isMd}
			<div class="seg" role="group" aria-label="Modo">
				<button aria-pressed={mode === 'edit' || (narrow && mode === 'split')} onclick={() => setMode('edit')}>Editar</button>
				{#if !narrow}<button aria-pressed={mode === 'split'} onclick={() => setMode('split')}>Dividido</button>{/if}
				<button aria-pressed={mode === 'view'} onclick={() => setMode('view')}>Vista</button>
			</div>
			{#if effective !== 'view'}
				<div class="fmt" role="toolbar" aria-label="Formato">
					<button title="Negrita (⌘B)" aria-label="Negrita" onclick={() => wrap('**')}><b>B</b></button>
					<button title="Cursiva (⌘I)" aria-label="Cursiva" onclick={() => wrap('*')}><i>I</i></button>
					<button title="Título" aria-label="Título" onclick={() => prefix('## ')}>H</button>
					<button title="Lista" aria-label="Lista" onclick={() => prefix('- ')}><Icon name="list" size={15} /></button>
					<button title="Casilla" aria-label="Casilla de tarea" onclick={() => prefix('- [ ] ')}><Icon name="check" size={15} /></button>
					<button title="Enlace" aria-label="Enlace" onclick={() => wrap('[', '](https://)', 'enlace')}><Icon name="link" size={15} /></button>
					<button title="Código" aria-label="Código" onclick={() => wrap('`')}><span class="mono">{'<>'}</span></button>
				</div>
			{/if}
		{/if}
		<span class="status small" class:warn={status === 'error'} class:muted={status !== 'error'} aria-live="polite">
			{#if status === 'saving'}<span class="spin"></span>{/if}{statusText}
		</span>
	</div>

	<div class="panes">
		{#if effective !== 'view'}
			<textarea
				bind:this={ta}
				bind:value={text}
				class:mono={!isMd}
				class:prose={isMd}
				onkeydown={onKey}
				onscroll={syncScroll}
				onblur={() => dirty && save()}
				spellcheck={isMd}
				aria-label="Contenido de {file.name}"
				placeholder={isMd ? 'Escribe en Markdown: # título, - lista, - [ ] tarea, **negrita**…' : ''}
			></textarea>
		{/if}
		{#if effective !== 'edit'}
			<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
			<div class="doc" bind:this={preview} onclick={onPreviewClick}>
				{#if text.trim()}
					{@html html}
				{:else}
					<p class="muted">Vacía. Pasa a «Editar» para escribir.</p>
				{/if}
			</div>
		{/if}
	</div>
	<div class="foot small muted">
		<span>{words} {words === 1 ? 'palabra' : 'palabras'}</span>
		<a href={rawUrl({ path: file.path, mtime: base }, true)} download={file.name}>Descargar</a>
	</div>
</div>

<style>
	.conflict {
		display: flex;
		align-items: center;
		gap: 12px;
		padding: 12px 14px;
		margin-bottom: 12px;
		background: var(--imp-bg, var(--danger-bg));
		color: var(--imp-ink, var(--danger-ink));
		flex-wrap: wrap;
	}
	.conflict p {
		margin: 0;
		flex: 1;
		min-width: 220px;
		font-size: 14px;
	}
	.c-acts {
		display: flex;
		gap: 6px;
		flex-wrap: wrap;
	}
	.ed {
		padding: 0;
		display: grid;
		grid-template-rows: auto 1fr auto;
		height: calc(100dvh - 250px);
		min-height: 420px;
		overflow: hidden;
	}
	.tools {
		display: flex;
		align-items: center;
		gap: 12px;
		padding: 10px 12px;
		border-bottom: 1px solid var(--line-soft);
		flex-wrap: wrap;
	}
	.tools .seg button {
		padding: 6px 11px;
	}
	.fmt {
		display: flex;
		gap: 2px;
	}
	.fmt button {
		width: 34px;
		height: 32px;
		border: 0;
		border-radius: 8px;
		background: transparent;
		color: var(--ink);
		display: grid;
		place-items: center;
		font-size: 14px;
		cursor: pointer;
	}
	.fmt button:hover {
		background: var(--chip);
	}
	.status {
		margin-left: auto;
		display: inline-flex;
		align-items: center;
		gap: 6px;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		max-width: 100%;
	}
	.warn {
		color: var(--danger-ink);
	}
	.spin {
		width: 10px;
		height: 10px;
		border-radius: 50%;
		border: 2px solid currentColor;
		border-right-color: transparent;
		animation: spin 0.8s linear infinite;
	}
	@keyframes spin {
		to {
			transform: rotate(360deg);
		}
	}
	.panes {
		display: grid;
		min-height: 0;
	}
	.split .panes {
		grid-template-columns: 1fr 1fr;
	}
	textarea {
		width: 100%;
		height: 100%;
		resize: none;
		border: 0;
		outline: none;
		padding: 22px 26px;
		background: transparent;
		color: var(--ink);
		font-size: 15px;
		line-height: 1.65;
		tab-size: 4;
		overflow: auto;
	}
	textarea.prose {
		font-family: var(--font-mono);
		font-size: 14px;
	}
	textarea.mono {
		font-family: var(--font-mono);
		font-size: 13.5px;
		line-height: 1.55;
		white-space: pre;
	}
	.split textarea {
		border-right: 1px solid var(--line-soft);
	}
	.doc {
		overflow: auto;
		padding: 22px 30px 40px;
		font-size: 15.5px;
		line-height: 1.65;
		overflow-wrap: anywhere;
	}
	.doc > :global(:first-child) {
		margin-top: 0;
	}
	.doc :global(h3) {
		font-family: var(--font-serif);
		font-weight: 400;
		font-size: 34px;
		line-height: 1.1;
		margin: 26px 0 10px;
	}
	.doc :global(h4) {
		font-size: 21px;
		margin: 24px 0 8px;
	}
	.doc :global(h5),
	.doc :global(h6) {
		font-size: 16.5px;
		margin: 20px 0 6px;
	}
	.doc :global(p) {
		margin: 0 0 12px;
	}
	.doc :global(ul),
	.doc :global(ol) {
		margin: 0 0 12px;
		padding-left: 22px;
	}
	.doc :global(li.sub) {
		margin-left: 20px;
	}
	.doc :global(li.task) {
		list-style: none;
		margin-left: -22px;
	}
	.doc :global(li.task.sub) {
		margin-left: -2px;
	}
	.doc :global(li.task input) {
		width: 16px;
		height: 16px;
		margin: 0 8px 0 0;
		vertical-align: -2px;
		accent-color: var(--ink);
		cursor: pointer;
	}
	.doc :global(li .done) {
		color: var(--muted);
		text-decoration: line-through;
	}
	.doc :global(a) {
		color: var(--link);
	}
	.doc :global(code) {
		font-family: var(--font-mono);
		font-size: 0.88em;
		background: var(--chip);
		padding: 1px 5px;
		border-radius: 5px;
	}
	.doc :global(pre) {
		background: var(--chip);
		padding: 14px 16px;
		border-radius: 12px;
		overflow: auto;
		margin: 0 0 14px;
	}
	.doc :global(pre code) {
		background: none;
		padding: 0;
		font-size: 13px;
	}
	.doc :global(blockquote) {
		margin: 0 0 12px;
		padding: 2px 0 2px 14px;
		border-left: 3px solid var(--line);
		color: var(--muted);
	}
	.doc :global(hr) {
		border: 0;
		border-top: 1px solid var(--line);
		margin: 22px 0;
	}
	.doc :global(img) {
		max-width: 100%;
		border-radius: 10px;
	}
	.doc :global(.md-table) {
		overflow: auto;
		margin: 0 0 14px;
	}
	.doc :global(table) {
		border-collapse: collapse;
		font-size: 14px;
	}
	.doc :global(th),
	.doc :global(td) {
		border: 1px solid var(--line);
		padding: 6px 10px;
		text-align: left;
	}
	.doc :global(th) {
		background: var(--chip);
	}
	.foot {
		display: flex;
		justify-content: space-between;
		padding: 8px 14px;
		border-top: 1px solid var(--line-soft);
	}
	.foot a {
		color: var(--muted);
	}
	@media (max-width: 720px) {
		.ed {
			height: calc(100dvh - 230px);
			min-height: 360px;
		}
		textarea,
		.doc {
			padding: 16px;
		}
		.fmt {
			order: 3;
			width: 100%;
			overflow-x: auto;
		}
	}
</style>
