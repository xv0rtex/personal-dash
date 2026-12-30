<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	import { goto, invalidateAll } from '$app/navigation';
	import type { Hit, HitGroup } from '#lib/server/search.ts';
	import { tick } from 'svelte';
	import Icon from './Icon.svelte';
	import { api } from '#lib/api.ts';
	import { ui } from '#lib/ui.svelte.ts';

	let { claude, todos = true, projects = true }: { claude: boolean; todos?: boolean; projects?: boolean } = $props();

	let dialog: HTMLDialogElement | undefined = $state();
	let text = $state('');
	let busy = $state(false);
	let field: HTMLTextAreaElement | undefined = $state();

	$effect(() => {
		if (!dialog) return;
		if (ui.quickAddOpen && !dialog.open) {
			text = '';
			dialog.showModal();
			tick().then(() => field?.focus());
		} else if (!ui.quickAddOpen && dialog.open) dialog.close();
	});

	// ---- Búsqueda global: mientras escribes, lo que ya tienes con ese texto ----
	let fast = $state<HitGroup[]>([]);
	let slow = $state<HitGroup[]>([]);
	let searching = $state(false);
	let sel = $state(-1);
	let timer: ReturnType<typeof setTimeout> | undefined;
	let seq = 0;
	const groups = $derived([...fast.filter((g) => g.id === 'pages'), ...slow, ...fast.filter((g) => g.id !== 'pages')]);
	const flat = $derived(groups.flatMap((g) => g.items));

	$effect(() => {
		const q = text.trim();
		clearTimeout(timer);
		sel = -1;
		if (q.length < 2 || q.includes('\n')) {
			fast = [];
			slow = [];
			searching = false;
			return;
		}
		const mine = ++seq;
		timer = setTimeout(async () => {
			searching = true;
			const enc = encodeURIComponent(q);
			api<{ groups: HitGroup[] }>(`/api/search?q=${enc}`)
				.then((r) => mine === seq && (fast = r.groups))
				.catch(() => {});
			try {
				const r = await api<{ groups: HitGroup[] }>(`/api/search?q=${enc}&slow=1`);
				if (mine === seq) slow = r.groups;
			} catch {
				/* sin red: se queda lo local */
			} finally {
				if (mine === seq) searching = false;
			}
		}, 180);
	});

	function open(h: Hit) {
		ui.quickAddOpen = false;
		if (h.chat) {
			ui.openChatId = h.chat;
			ui.assistantOpen = true;
		} else if (h.href) goto(h.href);
	}

	function onKey(e: KeyboardEvent) {
		if (!flat.length) return;
		if (e.key === 'ArrowDown') {
			e.preventDefault();
			sel = Math.min(sel + 1, flat.length - 1);
		} else if (e.key === 'ArrowUp') {
			e.preventDefault();
			sel = Math.max(sel - 1, -1);
		} else if (e.key === 'Enter' && sel >= 0) {
			e.preventDefault();
			open(flat[sel]);
		} else return;
		tick().then(() => document.querySelector('.qa-hit.sel')?.scrollIntoView({ block: 'nearest' }));
	}

	function todo() {
		const summary = text.trim();
		if (!summary) return;
		ui.quickAddOpen = false;
		// Abre el diálogo para poder ponerle aviso (la lista por defecto la elige el servidor)
		ui.todoDialog = { mode: 'new', lists: [], summary };
	}

	async function project() {
		const title = text.trim();
		if (!title) return;
		busy = true;
		try {
			await api('/api/projects', { body: { title, status: 'idea' } });
			ui.toast('Apuntado en proyectos');
			ui.quickAddOpen = false;
			invalidateAll();
		} catch (e) {
			ui.error(e);
		} finally {
			busy = false;
		}
	}

	function event() {
		const title = text.trim();
		ui.quickAddOpen = false;
		ui.eventDialog = { mode: 'new', title };
	}

	function ask() {
		const t = text.trim();
		ui.quickAddOpen = false;
		ui.ask(t);
	}
</script>

<dialog bind:this={dialog} onclose={() => (ui.quickAddOpen = false)} aria-label="Añadir rápido">
	<div class="sheet">
		<div class="grab" aria-hidden="true"></div>
		<label class="sr-only" for="qa">Qué quieres apuntar</label>
		<textarea id="qa" bind:this={field} bind:value={text} rows={groups.length ? 1 : 3} placeholder="Apunta algo o busca…" onkeydown={onKey}></textarea>
		{#if groups.length || (searching && text.trim().length >= 2)}
			<div class="results" role="listbox" aria-label="Resultados">
				{#each groups as g (g.id)}
					<div class="rg">
						<span class="rl">{g.label}</span>
						{#each g.items as h}
							{@const i = flat.indexOf(h)}
							<button class="qa-hit" class:sel={i === sel} role="option" aria-selected={i === sel} onclick={() => open(h)} onmouseenter={() => (sel = i)}>
								<Icon name={h.icon} size={15} />
								<span class="ht" translate={g.id === 'pages' ? undefined : 'no'}>{h.title}</span>
								{#if h.sub}<span class="hs" translate="no">{h.sub}</span>{/if}
							</button>
						{/each}
					</div>
				{/each}
				{#if searching}<span class="rl wait">Buscando en el calendario y el correo…</span>{/if}
			</div>
		{/if}
		<div class="opts">
			{#if todos}<button class="opt dark" onclick={todo} disabled={busy || !text.trim()}>
				<Icon name="check" size={20} /><span>Recordatorio</span>
			</button>{/if}
			{#if projects}<button class="opt" onclick={project} disabled={busy || !text.trim()}>
				<Icon name="folder" size={20} /><span>Proyecto</span>
			</button>{/if}
			<button class="opt" onclick={event}>
				<Icon name="calendar" size={20} /><span>Evento</span>
			</button>
			{#if claude}
				<button class="opt accent" onclick={ask}>
					<Icon name="sparkle" size={20} /><span>Claude</span>
				</button>
			{/if}
		</div>
	</div>
</dialog>

<style>
	dialog {
		border: 0;
		padding: 0;
		margin: auto auto 0;
		width: 100%;
		max-width: 560px;
		background: var(--card);
		color: var(--ink);
		border-radius: var(--radius-xl) var(--radius-xl) 0 0;
	}
	dialog::backdrop {
		background: rgb(14 15 18 / 0.35);
		backdrop-filter: blur(3px);
	}
	dialog[open] {
		animation: up 0.25s cubic-bezier(0.2, 0.9, 0.3, 1);
	}
	.sheet {
		padding: 12px 20px calc(24px + env(safe-area-inset-bottom));
		display: flex;
		flex-direction: column;
		gap: 16px;
	}
	.grab {
		width: 40px;
		height: 5px;
		border-radius: 9px;
		background: var(--line);
		align-self: center;
	}
	textarea {
		border: 0;
		outline: 0;
		resize: none;
		background: transparent;
		font-size: 20px;
		line-height: 1.4;
		color: var(--ink);
	}
	.results {
		max-height: min(46vh, 420px);
		overflow: auto;
		display: grid;
		gap: 10px;
		margin: -6px -8px 0;
		padding: 0 8px;
	}
	.rg {
		display: grid;
		gap: 2px;
	}
	.rl {
		font-size: 11px;
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: var(--muted);
		padding: 2px 8px;
	}
	.rl.wait {
		text-transform: none;
		letter-spacing: 0;
		font-size: 12px;
	}
	.qa-hit {
		display: grid;
		grid-template-columns: 18px minmax(0, auto) minmax(0, 1fr);
		gap: 10px;
		align-items: center;
		border: 0;
		background: transparent;
		color: var(--ink);
		text-align: left;
		padding: 8px;
		border-radius: 10px;
		font-size: 14px;
		cursor: pointer;
	}
	.qa-hit.sel {
		background: var(--chip);
	}
	.qa-hit :global(svg) {
		color: var(--muted);
	}
	.ht,
	.hs {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.hs {
		color: var(--muted);
		font-size: 12.5px;
	}
	.opts {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(0, 1fr));
		gap: 8px;
	}
	.opt {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 6px;
		padding: 14px 4px;
		border-radius: 18px;
		min-width: 0;
		border: 0;
		background: var(--chip);
		color: var(--ink);
		font-size: 12.5px;
		font-weight: 600;
		white-space: nowrap;
	}
	.opt.dark {
		background: var(--hero);
		color: var(--hero-ink);
	}
	.opt.accent {
		background: var(--accent);
		color: var(--on-accent);
	}
	@media (min-width: 900px) {
		dialog {
			margin: auto;
			border-radius: var(--radius-xl);
		}
		.grab {
			display: none;
		}
	}
	@keyframes up {
		from {
			transform: translateY(40px);
			opacity: 0;
		}
	}
</style>
