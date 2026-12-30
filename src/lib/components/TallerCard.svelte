<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { page } from '$app/state';
	import Icon from './Icon.svelte';
	import { api } from '#lib/api.ts';
	import { ui } from '#lib/ui.svelte.ts';
	import { markdown } from '#lib/md.ts';
	import type { Idea, IdeaStep } from '#lib/server/taller.ts';
	import StepsPanel from './StepsPanel.svelte';
	import type { Progress } from '#lib/steps.ts';

	let {
		idea: initial,
		steps: initialSteps,
		canCall,
		canTelegram
	}: { idea: Idea; steps: IdeaStep[]; canCall: boolean; canTelegram: boolean } = $props();

	// Copia local (se actualiza al consultar el estado) que se repone cuando cambian los datos de la página
	// svelte-ignore state_referenced_locally
	let idea = $state<Idea>(initial);
	let steps = $state<IdeaStep[]>([]);
	$effect.pre(() => {
		idea = initial;
		steps = initialSteps;
	});

	const busy = $derived(idea.status === 'working' || idea.status === 'queued');
	const base = $derived(`/api/taller/${idea.id}`);
	const fileUrl = (p: string, download = false) => `${base}/files/${p.split('/').map(encodeURIComponent).join('/')}${download ? '?descargar' : ''}`;
	const site = $derived(idea.files.find((f) => f.path === 'index.html') ?? idea.files.find((f) => /(^|\/)(dist|build|out|public)\/index\.html$/.test(f.path)) ?? null);
	const main = $derived(idea.main_files.length ? idea.main_files : []);
	const others = $derived(idea.files.filter((f) => !main.includes(f.path)));
	let showAll = $state(false);
	const lastStep = $derived(steps.at(-1));

	const size = (n: number) => (n < 1024 ? `${n} B` : n < 1024 ** 2 ? `${(n / 1024).toFixed(0)} KB` : `${(n / 1024 ** 2).toFixed(1)} MB`);
	const since = (ms: number) => {
		const m = Math.max(0, Math.round((Date.now() - ms) / 60_000));
		return m < 1 ? 'hace un momento' : m < 60 ? `hace ${m} min` : `hace ${Math.floor(m / 60)} h ${m % 60} min`;
	};
	const STATUS: Record<Idea['status'], string> = {
		queued: 'En cola',
		working: 'Trabajando',
		waiting: 'Esperando tu siguiente paso',
		failed: 'Falló el último paso',
		cancelled: 'Parada'
	};

	// Lo que va haciendo en vivo (pasos y lista de tareas), como en el chat
	let live = $state<{ progress: Progress; since: number } | null>(null);
	let clock = $state(0);
	$effect(() => {
		if (!busy) {
			live = null;
			return;
		}
		const t = setInterval(() => (clock = live ? Math.max(0, Math.round((Date.now() - live.since) / 1000)) : 0), 1000);
		return () => clearInterval(t);
	});

	// Mientras trabaja, se mira cada pocos segundos cómo va y si ha terminado (y entonces se recarga todo)
	$effect(() => {
		if (!busy) return;
		const poll = async () => {
			try {
				const r = await api<{ idea: Idea; steps: IdeaStep[]; live: { progress: Progress; since: number } | null }>(base);
				live = r.live;
				if (r.idea.status !== idea.status) {
					idea = r.idea;
					steps = r.steps;
					await invalidateAll();
				}
			} catch {
				/* la próxima */
			}
		};
		poll();
		const t = setInterval(poll, 3000);
		return () => clearInterval(t);
	});

	// ---- Subir archivos desde aquí: quedan en recibidos/ y se le avisa en el siguiente paso ----
	let uploaded = $state<string[]>([]);
	let uploading = $state(0);
	let over = $state(false);
	let picker: HTMLInputElement | undefined = $state();
	async function upload(list: FileList | File[] | null | undefined) {
		const files = [...(list ?? [])].slice(0, 20);
		for (const f of files) {
			if (f.size > 20 * 1024 * 1024) {
				ui.toast(`${f.name}: demasiado grande (máximo 20 MB)`, 'error');
				continue;
			}
			uploading++;
			try {
				const res = await fetch(`${base}/upload?name=${encodeURIComponent(f.name)}`, { method: 'POST', body: f, headers: { 'content-type': 'application/octet-stream' } });
				const r = (await res.json().catch(() => null)) as { path?: string; message?: string; idea?: Idea } | null;
				if (!res.ok || !r?.path) throw new Error(r?.message ?? `No he podido subir ${f.name}`);
				if (!uploaded.includes(r.path)) uploaded.push(r.path);
				if (r.idea) idea = r.idea;
			} catch (err) {
				ui.error(err);
			} finally {
				uploading--;
			}
		}
		if (picker) picker.value = '';
	}
	function onDrop(e: DragEvent) {
		e.preventDefault();
		over = false;
		upload(e.dataTransfer?.files);
	}

	// ---- Siguiente paso ----
	let next = $state('');
	let model = $state<'sonnet' | 'opus'>('sonnet');
	let notify = $state<'call' | 'telegram'>('telegram');
	$effect.pre(() => {
		model = initial.model;
		notify = initial.notify === 'call' && !canCall ? 'telegram' : initial.notify;
	});
	let sending = $state(false);

	async function sendNext(e: SubmitEvent) {
		e.preventDefault();
		if (!next.trim() || sending) return;
		sending = true;
		try {
			// Lo que has subido desde aquí: que sepa que lo tiene y dónde
			const note = uploaded.length ? `\n\nTe he subido ${uploaded.length === 1 ? 'este archivo' : 'estos archivos'}: ${uploaded.join(', ')}.` : '';
			const r = await api<{ idea: Idea; position: number }>(base, { body: { instructions: next.trim() + note, model, notify } });
			idea = r.idea;
			next = '';
			uploaded = [];
			ui.toast(r.position ? `En cola: hay ${r.position} por delante` : 'Claude se pone con ello');
			await invalidateAll();
		} catch (err) {
			ui.error(err);
		} finally {
			sending = false;
		}
	}

	let stopping = $state(false);
	async function stop() {
		stopping = true;
		try {
			const r = await api<{ message: string }>(base, { method: 'DELETE' });
			ui.toast(r.message);
		} catch (err) {
			ui.error(err);
		} finally {
			stopping = false;
		}
	}

	let toTg = $state<string | null>(null);
	async function telegram(all: boolean, files?: string[]) {
		toTg = all ? 'all' : (files?.[0] ?? 'main');
		try {
			const r = await api<{ message: string }>(`${base}/telegram`, { body: { all, files } });
			ui.toast(r.message);
		} catch (err) {
			ui.error(err);
		} finally {
			toTg = null;
		}
	}
</script>

<section class="card taller" aria-labelledby="h-taller">
	<div class="card-head">
		<h2 id="h-taller" class="card-title"><Icon name="sparkle" size={17} /> Taller</h2>
		<div class="chips">
			<span class="st {idea.status}">
				{#if busy}<span class="spin"></span>{/if}{STATUS[idea.status]}
			</span>
			<span class="chip-s">{idea.model === 'opus' ? 'Opus' : 'Sonnet'}</span>
			<span class="chip-s">{idea.notify === 'call' ? 'Te llama' : 'Te avisa'}</span>
		</div>
	</div>

	{#if busy}
		<div class="working">
			<p class="small">
				Claude está {idea.status === 'queued' ? 'esperando turno para' : ''} trabajar en esto{lastStep ? ` desde ${since(lastStep.started_at)}` : ''}.
				{idea.notify === 'call' ? 'Te llamará' : 'Te escribirá'} al terminar.
			</p>
			{#if lastStep}<p class="tiny muted ask">«{lastStep.prompt.slice(0, 240)}{lastStep.prompt.length > 240 ? '…' : ''}»</p>{/if}
			{#if live && (live.progress.steps.length || live.progress.todos || live.progress.now)}
				<StepsPanel progress={live.progress} live seconds={clock} />
			{/if}
			<button class="btn btn-sm btn-soft" onclick={stop} disabled={stopping}>{stopping ? 'Parando…' : 'Parar'}</button>
		</div>
	{/if}

	{#if idea.status === 'failed' && idea.error}
		<div class="err small"><Icon name="warning" size={15} /><span>{idea.error}</span></div>
	{/if}

	{#if idea.summary && !busy}
		<div class="sum md small">{@html markdown(idea.summary)}</div>
		{#if idea.question}<p class="q"><Icon name="arrow" size={14} />{idea.question}</p>{/if}
	{/if}
	{#if !busy && lastStep?.progress?.steps.length}
		<StepsPanel progress={lastStep.progress} />
	{/if}

	{#if idea.files.length}
		<div class="files">
			<div class="f-head">
				<span class="lbl">Archivos · {idea.files.length}</span>
				<div class="f-acts">
					{#if site}<a class="btn btn-sm btn-dark" href={fileUrl(site.path)} target="_blank" rel="noopener"><Icon name="external" size={13} />Ver la web</a>{/if}
					<a class="btn btn-sm btn-soft" href="{base}/zip"><Icon name="folder" size={13} />Todo (.zip)</a>
					{#if canTelegram}
						<button class="btn btn-sm btn-soft" onclick={() => telegram(false)} disabled={!!toTg} title="Los principales (o todo en .zip si son muchos)"><Icon name="send" size={13} />{toTg === 'main' ? 'Enviando…' : 'A Telegram'}</button>
					{/if}
				</div>
			</div>
			{#if page.data.flags?.mac && idea.folder}
				<p class="onmac small"><Icon name="check" size={13} />Vinculado con tu Mac: <code>Dash/Proyectos/{idea.folder}</code></p>
			{/if}
			<ul>
				{#each main as p (p)}
					{@const f = idea.files.find((x) => x.path === p)}
					<li class="main-f">
						<a href={fileUrl(p)} target="_blank" rel="noopener" class="mono">{p}</a>
						{#if f}<span class="tiny muted">{size(f.size)}</span>{/if}
						<a class="mini" href={fileUrl(p, true)} aria-label="Descargar {p}"><Icon name="arrow" size={13} /></a>
						{#if canTelegram}<button class="mini" onclick={() => telegram(false, [p])} disabled={!!toTg} aria-label="Mandar {p} a Telegram"><Icon name="send" size={12} /></button>{/if}
					</li>
				{/each}
				{#if others.length}
					{#if showAll || !main.length}
						{#each others.slice(0, 200) as f (f.path)}
							<li>
								<a href={fileUrl(f.path)} target="_blank" rel="noopener" class="mono">{f.path}</a>
								<span class="tiny muted">{size(f.size)}</span>
								<a class="mini" href={fileUrl(f.path, true)} aria-label="Descargar {f.path}"><Icon name="arrow" size={13} /></a>
							</li>
						{/each}
					{:else}
						<li><button class="more small" onclick={() => (showAll = true)}>Ver los otros {others.length}</button></li>
					{/if}
				{/if}
			</ul>
		</div>
	{/if}

	<div class="up" class:over role="group" aria-label="Archivos para Claude" ondragover={(e) => (e.preventDefault(), (over = true))} ondragleave={() => (over = false)} ondrop={onDrop}>
		<input bind:this={picker} type="file" multiple hidden onchange={(e) => upload(e.currentTarget.files)} />
		<button type="button" class="btn btn-sm btn-soft" onclick={() => picker?.click()} disabled={uploading > 0}>
			<Icon name="plus" size={13} />{uploading ? 'Subiendo…' : 'Subir archivos'}
		</button>
		<span class="tiny muted">
			{#if uploaded.length}
				Subido a <code>recibidos/</code>: <span translate="no">{uploaded.map((p) => p.replace(/^recibidos\//, '')).join(', ')}</span>. {busy ? 'Díselo en el siguiente paso.' : 'Se lo digo al seguir.'}
			{:else}
				O arrástralos aquí (hasta 20 MB cada uno): los tendrá en su carpeta <code>recibidos/</code>.
			{/if}
		</span>
	</div>

	{#if !busy}
		<form class="next" onsubmit={sendNext}>
			<label class="sr-only" for="t-next">Siguiente paso</label>
			<textarea id="t-next" bind:value={next} rows="2" maxlength="8000" placeholder={idea.question ? `${idea.question}` : '¿Cómo sigo?'}></textarea>
			<div class="n-row">
				<div class="seg" role="group" aria-label="Modelo">
					<button type="button" aria-pressed={model === 'sonnet'} onclick={() => (model = 'sonnet')}>Sonnet</button>
					<button type="button" aria-pressed={model === 'opus'} onclick={() => (model = 'opus')} title="Para lo importante: más capaz y más lento">Opus</button>
				</div>
				<div class="seg" role="group" aria-label="Aviso al terminar">
					{#if canCall}<button type="button" aria-pressed={notify === 'call'} onclick={() => (notify = 'call')}>Llámame</button>{/if}
					<button type="button" aria-pressed={notify === 'telegram'} onclick={() => (notify = 'telegram')}>Un aviso</button>
				</div>
				<button class="btn btn-sm btn-dark go" disabled={!next.trim() || sending}>{sending ? 'Enviando…' : 'Seguir'}</button>
			</div>
		</form>
	{/if}
</section>

<style>
	.up {
		display: flex;
		align-items: center;
		gap: 10px;
		flex-wrap: wrap;
		padding: 8px 10px;
		border: 1px dashed var(--line);
		border-radius: 12px;
	}
	.up.over {
		border-color: var(--ink);
		background: var(--chip);
	}
	.up code {
		font-family: var(--font-mono);
		font-size: 11px;
	}
	.taller {
		display: flex;
		flex-direction: column;
		gap: 14px;
	}
	.card-title {
		display: inline-flex;
		align-items: center;
		gap: 8px;
	}
	.chips {
		display: flex;
		gap: 6px;
		flex-wrap: wrap;
		justify-content: flex-end;
	}
	.st,
	.chip-s {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		font-size: 12px;
		padding: 3px 10px;
		border-radius: 99px;
		background: var(--chip);
	}
	.st.working,
	.st.queued {
		background: var(--accent);
		color: var(--on-accent);
		font-weight: 600;
	}
	.st.waiting {
		background: var(--ink);
		color: var(--bg);
	}
	.st.failed {
		background: var(--danger-bg);
		color: var(--danger-ink);
	}
	.spin {
		width: 10px;
		height: 10px;
		border-radius: 99px;
		border: 2px solid currentColor;
		border-right-color: transparent;
		animation: spin 0.8s linear infinite;
	}
	@keyframes spin {
		to {
			transform: rotate(360deg);
		}
	}
	.working {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 6px;
		padding: 12px 14px;
		border-radius: var(--radius-md);
		background: var(--chip);
	}
	.working p {
		margin: 0;
	}
	.ask {
		font-style: italic;
	}
	.err {
		display: flex;
		gap: 8px;
		align-items: flex-start;
		padding: 10px 12px;
		border-radius: 12px;
		background: var(--danger-bg);
		color: var(--danger-ink);
	}
	.sum {
		line-height: 1.55;
	}
	.sum :global(p) {
		margin: 0 0 6px;
	}
	.q {
		margin: 0;
		display: flex;
		gap: 8px;
		align-items: flex-start;
		font-weight: 500;
		font-size: 14.5px;
	}
	.q :global(svg) {
		flex-shrink: 0;
		margin-top: 3px;
	}
	.files {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
	.f-head {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 8px;
		flex-wrap: wrap;
	}
	.lbl {
		font-size: 12px;
		font-weight: 600;
		color: var(--muted);
	}
	.f-acts {
		display: flex;
		gap: 6px;
		flex-wrap: wrap;
	}
	.files ul {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		max-height: 260px;
		overflow: auto;
	}
	.files li {
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 5px 0;
		border-top: 1px solid var(--line-soft);
		font-size: 13px;
	}
	.files li:first-child {
		border-top: 0;
	}
	.files li a.mono {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		color: var(--ink);
		text-decoration: none;
		font-size: 12.5px;
	}
	.files li a.mono:hover {
		text-decoration: underline;
	}
	.main-f a.mono {
		font-weight: 600;
	}
	.mini {
		display: inline-grid;
		place-items: center;
		width: 26px;
		height: 26px;
		border-radius: 8px;
		border: 0;
		background: var(--chip);
		color: var(--ink);
		cursor: pointer;
	}
	a.mini :global(svg) {
		transform: rotate(90deg);
	}
	.more {
		border: 0;
		background: none;
		color: var(--link);
		cursor: pointer;
		padding: 0;
	}
	.next {
		display: flex;
		flex-direction: column;
		gap: 8px;
		background: var(--chip);
		border-radius: 18px;
		padding: 12px;
	}
	.next textarea {
		width: 100%;
		border: 0;
		outline: 0;
		resize: vertical;
		background: transparent;
		color: var(--ink);
		font: inherit;
		font-size: 14.5px;
		line-height: 1.5;
	}
	.n-row {
		display: flex;
		align-items: center;
		gap: 8px;
		flex-wrap: wrap;
	}
	.seg {
		display: inline-flex;
		gap: 2px;
		padding: 3px;
		border-radius: 99px;
		background: var(--card);
	}
	.seg button {
		border: 0;
		background: none;
		font: inherit;
		font-size: 12.5px;
		color: var(--muted);
		padding: 4px 10px;
		border-radius: 99px;
		cursor: pointer;
	}
	.seg button[aria-pressed='true'] {
		background: var(--ink);
		color: var(--bg);
		font-weight: 600;
	}
	.go {
		margin-left: auto;
	}
	.onmac {
		display: flex;
		align-items: center;
		gap: 6px;
		margin: 0 0 6px;
		color: var(--muted);
		flex-wrap: wrap;
	}
	.onmac code {
		font-family: var(--font-mono);
		font-size: 12px;
		color: var(--ink);
		word-break: break-all;
	}
</style>
