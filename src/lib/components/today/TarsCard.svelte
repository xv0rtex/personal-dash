<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	// Lo último que te ha propuesto TARS hoy, con los mismos botones que en Telegram
	import { onMount } from 'svelte';
	import { goto, invalidateAll } from '$app/navigation';
	import { page } from '$app/state';
	import { api } from '#lib/api.ts';
	import { ui } from '#lib/ui.svelte.ts';

	type Nudge = { id: number; kind: string; title: string; body: string; path: string | null; buttons: { op: string; text: string }[] };
	let { nudge }: { nudge: Nudge } = $props();
	let busy = $state(false);

	// Una pregunta suya se contesta hablando: abre el chat con ella ya escrita
	const chat = $derived(nudge.kind === 'charla');
	const reply = () => ui.answer(nudge.body);
	onMount(() => {
		// Desde la notificación, directamente a contestar
		if (!chat || !page.url.searchParams.has('contestar')) return;
		reply();
		goto('/', { replaceState: true });
	});

	async function answer(op: string) {
		busy = true;
		try {
			const r = await api<{ text: string }>('/api/tars', { body: { id: nudge.id, op } });
			ui.toast(r.text);
			await invalidateAll();
		} catch (e) {
			ui.error(e);
		} finally {
			busy = false;
		}
	}
</script>

<section class="card tars" aria-label="Propuesta de TARS">
	<div class="txt">
		<span class="who small muted"><span class="dot"></span>TARS</span>
		{#if nudge.path && !chat}<a class="title serif" href={nudge.path} translate="no">{nudge.title}</a>{:else}<span class="title serif" translate="no">{nudge.title}</span>{/if}
		<p translate="no">{nudge.body}</p>
	</div>
	<div class="act">
		{#if chat}<button class="btn btn-sm btn-dark" onclick={reply}>Contestar</button>{/if}
		{#each nudge.buttons as b, i (b.op)}
			<button class="btn btn-sm {i === 0 && !chat ? 'btn-dark' : 'btn-soft'}" onclick={() => answer(b.op)} disabled={busy}>{b.text}</button>
		{/each}
	</div>
</section>

<style>
	.tars {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 16px 32px;
	}
	.txt {
		display: flex;
		flex-direction: column;
		gap: 6px;
		min-width: 0;
	}
	.who {
		display: inline-flex;
		align-items: center;
		gap: 8px;
	}
	.dot {
		width: 8px;
		height: 8px;
		border-radius: 50%;
		background: var(--accent);
	}
	.title {
		font-size: 24px;
		line-height: 1.15;
		color: var(--ink);
		text-decoration: none;
		overflow-wrap: anywhere;
	}
	p {
		margin: 0;
		line-height: 1.5;
		white-space: pre-line;
		overflow-wrap: anywhere;
	}
	.act {
		display: flex;
		flex-wrap: wrap;
		justify-content: flex-end;
		gap: 8px;
		max-width: 380px;
		flex-shrink: 0;
	}
	@media (max-width: 899px) {
		.tars {
			flex-direction: column;
			align-items: stretch;
		}
		.act {
			justify-content: flex-start;
			max-width: none;
		}
	}
</style>
