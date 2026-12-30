<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	import { page } from '$app/state';
	// El resumen del día: un titular con lo importante y un texto para leerlo una vez al abrir
	import { onMount } from 'svelte';
	import { api } from '#lib/api.ts';
	import { boldMd, ui } from '#lib/ui.svelte.ts';
	import { splitSummary } from '#lib/summary.ts';
	import { hhmm, localParts } from '#lib/time.ts';

	type Summary = { text: string; createdAt: number } | null;
	let { summary, enabled, chips }: { summary: Summary; enabled: boolean; chips: string[] } = $props();

	let current = $state<Summary>(null);
	let loading = $state(false);
	let failed = $state('');

	$effect(() => {
		current = summary;
	});

	const greeting = $derived.by(() => {
		const h = localParts().hour;
		return h >= 6 && h < 13 ? 'Buenos días' : h >= 13 && h < 21 ? 'Buenas tardes' : 'Buenas noches';
	});
	const text = $derived(current ? splitSummary(current.text) : null);

	async function generate(force: boolean) {
		if (loading) return;
		loading = true;
		failed = '';
		try {
			current = await api<Summary>('/api/summary', { method: force ? 'POST' : 'GET', body: force ? {} : undefined });
		} catch (e) {
			failed = e instanceof Error ? e.message : String(e);
			if (force && current) ui.error(e);
		} finally {
			loading = false;
		}
	}

	onMount(() => {
		if (enabled && !summary) generate(false);
	});
</script>

<section class="card-hero hero" aria-label="Resumen del día">
	<div class="top">
		<span class="label">
			<span class="dot" style="background: var(--accent)"></span>
			{#if current}{loading ? 'reescribiéndolo…' : `Resumen del día · escrito a las ${hhmm(new Date(current.createdAt))}`}{:else}Resumen del día{/if}
		</span>
		{#if enabled}
			<div class="btns">
				<a class="ghost" href="/repaso">Repaso semanal</a>
				<button class="ghost" onclick={() => ui.ask()}>Preguntar</button>
				<button class="ghost" onclick={() => generate(true)} disabled={loading}>{loading ? 'Pensando…' : 'Regenerar'}</button>
			</div>
		{/if}
	</div>

	<h1 class="serif">{greeting}{#if page.data.owner}, <em>{page.data.owner}</em>{/if}</h1>

	{#if loading && !current}
		<div class="lines" aria-label="Generando resumen">
			<span class="sk big" style="width: 82%"></span>
			<span class="sk" style="width: 70%"></span>
			<span class="sk" style="width: 48%"></span>
		</div>
	{:else if text}
		<div class="say" class:fading={loading}>
			{#if text.headline}<h2 translate="no">{@html boldMd(text.headline)}</h2>{/if}
			{#if text.body}<p class="text" translate="no">{@html boldMd(text.body)}</p>{/if}
		</div>
	{:else if failed}
		<p class="text err">No he podido generar el resumen: {failed}</p>
	{:else if !enabled}
		<p class="text">Para que Claude te lo resuma en una frase, añade CLAUDE_CODE_OAUTH_TOKEN.</p>
	{/if}

	{#if chips.length || text?.brain}
		<div class="foot">
			{#if chips.length}<div class="chips">{#each chips as c (c)}<span>{c}</span>{/each}</div>{/if}
			{#if text?.brain}<a class="brain" href="/cerebro" translate="no">{text.brain}</a>{/if}
		</div>
	{/if}
</section>

<style>
	.hero {
		display: flex;
		flex-direction: column;
		gap: 24px;
		position: relative;
		overflow: hidden;
	}
	.top {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 12px;
		flex-wrap: wrap;
	}
	.label {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		font-size: 13px;
		color: var(--hero-muted);
	}
	.btns {
		display: flex;
		gap: 6px;
	}
	.ghost {
		background: transparent;
		color: var(--hero-ink);
		border: 1px solid var(--hero-line);
		border-radius: 999px;
		padding: 8px 14px;
		font-size: 13px;
		transition: background 0.15s;
		text-decoration: none;
		white-space: nowrap;
	}
	.ghost:hover:not(:disabled) {
		background: var(--hero-chip);
	}
	.say {
		display: grid;
		gap: 10px;
		transition: opacity 0.2s;
	}
	.fading {
		opacity: 0.5;
	}
	h1 {
		margin: 0;
		font-size: clamp(44px, 5vw, 64px);
		line-height: 1;
	}
	h1 em {
		color: var(--accent);
	}
	h2 {
		margin: 0;
		font-size: 22px;
		font-weight: 600;
		line-height: 1.3;
		letter-spacing: -0.01em;
		max-width: 680px;
		text-wrap: balance;
	}
	h2 :global(strong) {
		font-weight: inherit;
	}
	.text {
		margin: 0;
		font-size: 17px;
		line-height: 1.55;
		color: var(--hero-text);
		max-width: 680px;
	}
	.text :global(strong) {
		color: #fff;
		font-weight: 600;
	}
	.text.err {
		color: #ffb4a2;
		font-size: 15px;
	}
	.lines {
		display: flex;
		flex-direction: column;
		gap: 12px;
		max-width: 760px;
	}
	.sk {
		height: 16px;
		border-radius: 8px;
		background: linear-gradient(90deg, var(--hero-chip), #34353b, var(--hero-chip));
		background-size: 200% 100%;
		animation: shimmer 1.4s infinite linear;
	}
	.sk.big {
		height: 38px;
	}
	@keyframes shimmer {
		to {
			background-position: -200% 0;
		}
	}
	.foot {
		display: grid;
		gap: 14px;
		margin-top: auto;
	}
	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
	}
	.chips span {
		background: var(--hero-chip);
		border-radius: 999px;
		padding: 8px 14px;
		font-size: 13px;
	}
	.brain {
		font-size: 13px;
		line-height: 1.5;
		color: var(--hero-muted);
		text-decoration: none;
	}
	.brain:hover {
		color: var(--hero-ink);
	}
	@media (max-width: 899px) {
		.hero {
			padding: 22px;
			gap: 18px;
			border-radius: 26px;
		}
		/* Primero lo que hay que leer: los botones, al final */
		.top {
			display: contents;
		}
		.btns {
			order: 1;
		}
		.ghost {
			padding-inline: 12px;
		}
		h1 {
			font-size: 40px;
		}
		h2 {
			font-size: 19px;
		}
		.text {
			font-size: 16px;
		}
		.chips span {
			padding: 6px 12px;
			font-size: 12px;
		}
	}
</style>
