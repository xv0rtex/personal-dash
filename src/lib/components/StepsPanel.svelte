<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	import Icon from '#lib/components/Icon.svelte';
	import { STEP_ICON, type Progress } from '#lib/steps.ts';

	// Lo que hace Claude mientras responde, como en la app de Claude: una línea con lo de ahora
	// y, al pulsarla, la lista de tareas y todos los pasos.
	let { progress, live = false, seconds = 0 }: { progress: Progress | null; live?: boolean; seconds?: number } = $props();
	let open = $state(false);

	const steps = $derived(progress?.steps ?? []);
	const todos = $derived(progress?.todos ?? null);
	const tools = $derived(steps.filter((s) => s.k === 'tool').length);
	const done = $derived(todos?.filter((t) => t.status === 'completed').length ?? 0);
	const last = $derived([...steps].reverse().find((s) => s.k === 'tool') ?? steps.at(-1));
	const headline = $derived(live ? (progress?.now ?? last?.t ?? 'Pensando…') : tools ? `Ha hecho ${tools} ${tools === 1 ? 'paso' : 'pasos'}` : 'Lo que ha ido pensando');
	const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

	let list: HTMLOListElement | undefined = $state();
	// Abierto y trabajando: que se vea siempre lo último
	$effect(() => {
		void steps.length;
		if (open && live && list) list.scrollTop = list.scrollHeight;
	});
</script>

{#if live || steps.length || todos}
	<div class="steps" class:live>
		<button class="head" onclick={() => (open = !open)} aria-expanded={open}>
			{#if live}<span class="spin" aria-hidden="true"></span>{:else}<Icon name="check" size={14} />{/if}
			<span class="hl">{headline}</span>
			<span class="meta tiny">
				{#if todos?.length}{done}/{todos.length}{/if}
				{#if live && seconds >= 1}<span class="mono">{clock(seconds)}</span>{/if}
			</span>
			<Icon name="next" size={14} class={open ? 'rot open' : 'rot'} />
		</button>
		{#if open}
			<div class="body">
				{#if todos?.length}
					<ul class="todos">
						{#each todos as t, i (i)}
							<li class={t.status}>
								<span class="box">{#if t.status === 'completed'}<Icon name="check" size={11} stroke={3} />{/if}</span>
								<span>{t.status === 'in_progress' && t.activeForm ? t.activeForm : t.content}</span>
							</li>
						{/each}
					</ul>
				{/if}
				{#if steps.length}
					<ol bind:this={list}>
						{#each steps as s, i (i)}
							<li class="k-{s.k}" class:err={s.err}>
								<span class="ic">
									{#if s.k === 'tool'}<Icon name={STEP_ICON[s.i ?? 'tool'] ?? 'sliders'} size={13} />{:else if s.k === 'think'}<Icon name="sparkle" size={13} />{:else}<Icon name="send" size={12} />{/if}
								</span>
								<span class="tx" title={s.d}>{s.t}{#if s.err}<em>&nbsp;· falló</em>{/if}</span>
								<span class="at mono">{clock(s.s)}</span>
							</li>
						{/each}
					</ol>
				{:else if live}
					<p class="tiny muted none">Aún no ha empezado a usar herramientas.</p>
				{/if}
			</div>
		{/if}
	</div>
{/if}

<style>
	.steps {
		border: 1px solid var(--line);
		border-radius: 12px;
		background: var(--card);
		overflow: hidden;
		max-width: 100%;
	}
	.head {
		width: 100%;
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 8px 10px;
		border: 0;
		background: transparent;
		color: var(--ink);
		font: inherit;
		font-size: 13px;
		text-align: left;
		cursor: pointer;
	}
	.head:hover {
		background: var(--chip);
	}
	.hl {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.live .hl {
		font-weight: 500;
	}
	.meta {
		display: inline-flex;
		gap: 8px;
		color: var(--muted);
		flex: none;
	}
	.head :global(.rot) {
		flex: none;
		color: var(--muted);
		transition: transform 0.15s;
	}
	.head :global(.rot.open) {
		transform: rotate(90deg);
	}
	.spin {
		width: 12px;
		height: 12px;
		flex: none;
		border-radius: 50%;
		border: 2px solid var(--ink);
		border-right-color: transparent;
		animation: spin 0.8s linear infinite;
	}
	@keyframes spin {
		to {
			transform: rotate(360deg);
		}
	}
	.body {
		border-top: 1px solid var(--line-soft);
	}
	.todos {
		list-style: none;
		margin: 0;
		padding: 8px 10px;
		display: grid;
		gap: 5px;
		border-bottom: 1px solid var(--line-soft);
		font-size: 13px;
	}
	.todos li {
		display: flex;
		align-items: flex-start;
		gap: 8px;
	}
	.box {
		width: 15px;
		height: 15px;
		flex: none;
		margin-top: 2px;
		border-radius: 4px;
		border: 1.5px solid var(--line);
		display: grid;
		place-items: center;
	}
	.completed {
		color: var(--muted);
		text-decoration: line-through;
	}
	.completed .box {
		background: var(--ink);
		border-color: var(--ink);
		color: var(--bg);
	}
	.in_progress {
		font-weight: 600;
	}
	.in_progress .box {
		border-color: var(--ink);
	}
	ol {
		list-style: none;
		margin: 0;
		padding: 6px 0;
		max-height: 300px;
		overflow: auto;
	}
	ol li {
		display: grid;
		grid-template-columns: 18px minmax(0, 1fr) auto;
		gap: 8px;
		align-items: start;
		padding: 4px 10px;
		font-size: 12.5px;
		line-height: 1.4;
	}
	.ic {
		color: var(--muted);
		display: grid;
		place-items: center;
		height: 17px;
	}
	.tx {
		overflow-wrap: anywhere;
	}
	.k-text .tx {
		color: var(--muted);
	}
	.k-think .tx {
		color: var(--muted);
		font-style: italic;
	}
	.err .tx em {
		color: var(--danger-ink);
		font-style: normal;
	}
	.at {
		font-size: 10.5px;
		color: var(--muted);
		padding-top: 1px;
	}
	.none {
		margin: 0;
		padding: 8px 10px;
	}
</style>
