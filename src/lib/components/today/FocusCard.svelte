<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	// Foco sin empezar: una línea en Hoy y, al tocarla, en qué y cuánto
	import { invalidateAll } from '$app/navigation';
	import Icon from '../Icon.svelte';
	import { api } from '#lib/api.ts';
	import { ui } from '#lib/ui.svelte.ts';
	import { formatDuration, hhmm } from '#lib/time.ts';
	import type { FocusView } from '#lib/server/focus.ts';

	const LENGTHS = [20, 30, 45, 60, 90];
	const OTHER = 'otra';
	let { focus }: { focus: FocusView } = $props();
	let dialog: HTMLDialogElement | undefined = $state();
	let pick = $state(OTHER);
	let text = $state('');
	let minutes = $state(45);
	let until = $state('');
	let busy = $state(false);

	const ready = $derived(pick !== OTHER || !!text.trim());

	function choose(key: string) {
		pick = key;
		minutes = focus.options.find((o) => o.key === key)?.minutes ?? minutes;
	}
	function open() {
		text = '';
		choose(focus.options[0]?.key ?? OTHER);
		dialog?.showModal();
	}
	$effect(() => {
		until = hhmm(new Date(Date.now() + minutes * 60_000));
	});

	async function start(e: SubmitEvent) {
		e.preventDefault();
		if (!ready) return;
		busy = true;
		try {
			await api('/api/focus', { body: { subject: pick === OTHER ? `t:${text.trim()}` : pick, minutes } });
			dialog?.close();
			await invalidateAll();
			window.scrollTo({ top: 0, behavior: 'smooth' });
		} catch (err) {
			ui.error(err);
		} finally {
			busy = false;
		}
	}
</script>

<section aria-label="Foco">
	<button class="line" onclick={open}>
		<span class="name">Foco</span>
		<span class="muted sum">{focus.today ? `${formatDuration(focus.today)} hoy` : focus.week ? `${formatDuration(focus.week)} esta semana` : 'Un rato para una sola cosa'}</span>
		<span class="go"><Icon name="play" size={13} />Empezar</span>
	</button>
</section>

<dialog bind:this={dialog} aria-labelledby="fo-title">
	<form onsubmit={start}>
		<header>
			<h2 id="fo-title" class="serif">Foco</h2>
			<button type="button" class="btn btn-icon btn-soft" onclick={() => dialog?.close()} aria-label="Cerrar"><Icon name="close" size={16} /></button>
		</header>

		<div class="field">
			<span class="label" id="fo-what">En qué</span>
			<div class="pills" role="radiogroup" aria-labelledby="fo-what">
				{#each focus.options as o (o.key)}
					<button type="button" class="pill" class:active={pick === o.key} role="radio" aria-checked={pick === o.key} onclick={() => choose(o.key)} translate="no"><span>{o.label}</span></button>
				{/each}
				<button type="button" class="pill" class:active={pick === OTHER} role="radio" aria-checked={pick === OTHER} onclick={() => choose(OTHER)}>Otra cosa</button>
			</div>
			{#if pick === OTHER}<input class="input" bind:value={text} maxlength="60" placeholder="Preparar la presentación" aria-label="En qué te centras" />{/if}
		</div>

		<div class="field">
			<span class="label" id="fo-long">Cuánto</span>
			<div class="long" role="radiogroup" aria-labelledby="fo-long">
				{#each LENGTHS as n (n)}
					<button type="button" class:on={minutes === n} role="radio" aria-checked={minutes === n} aria-label="{n} minutos" onclick={() => (minutes = n)}><span class="serif">{n}</span><span class="tiny">min</span></button>
				{/each}
			</div>
		</div>

		<button class="btn btn-dark start" disabled={busy || !ready}><Icon name="play" size={15} />Empezar, hasta las {until}</button>
	</form>
</dialog>

<style>
	section {
		background: var(--card);
		border: 1px solid var(--line);
		border-radius: 18px;
	}
	.line {
		width: 100%;
		display: flex;
		align-items: center;
		gap: 10px;
		height: 44px;
		padding: 0 7px 0 18px;
		border: 0;
		border-radius: inherit;
		background: none;
		color: var(--ink);
		font-size: 13px;
		text-align: left;
		white-space: nowrap;
	}
	.name {
		font-weight: 600;
	}
	.sum {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.go {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		height: 30px;
		padding: 0 12px;
		border-radius: 99px;
		background: var(--chip);
		font-weight: 500;
	}
	dialog {
		border: 0;
		padding: 0;
		border-radius: var(--radius-xl);
		background: var(--card);
		color: var(--ink);
		width: min(480px, calc(100vw - 24px));
		max-height: calc(100dvh - 24px);
		box-shadow: var(--shadow-pop);
	}
	dialog::backdrop {
		background: rgb(14 15 18 / 0.35);
		backdrop-filter: blur(3px);
	}
	form {
		padding: 24px;
		display: flex;
		flex-direction: column;
		gap: 20px;
	}
	header {
		display: flex;
		justify-content: space-between;
		align-items: center;
	}
	h2 {
		margin: 0;
		font-size: 32px;
		line-height: 1;
	}
	.field {
		gap: 10px;
	}
	.pills {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
	}
	.pill {
		min-height: 40px;
		max-width: 100%;
	}
	.pill span {
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.long {
		display: grid;
		grid-template-columns: repeat(5, minmax(0, 1fr));
		gap: 6px;
	}
	.long button {
		display: grid;
		justify-items: center;
		gap: 2px;
		padding: 12px 0 10px;
		border: 0;
		border-radius: 16px;
		background: var(--chip);
		color: var(--ink);
	}
	.long .serif {
		font-size: 30px;
		line-height: 1;
	}
	.long .on {
		background: var(--accent);
		color: var(--on-accent);
	}
	.start {
		height: 50px;
	}
	@media (max-width: 560px) {
		dialog {
			margin: auto auto 0;
			width: 100%;
			max-width: 100%;
			border-radius: var(--radius-xl) var(--radius-xl) 0 0;
			padding-bottom: env(safe-area-inset-bottom);
		}
		form {
			padding: 20px;
		}
	}
</style>
