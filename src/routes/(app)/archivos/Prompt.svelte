<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts" module>
	export type PromptSpec = {
		title: string;
		label?: string;
		/** Sin value: solo confirmar */
		value?: string;
		hint?: string;
		ok: string;
		danger?: boolean;
		/** Qué parte del texto sale seleccionada (p. ej. el nombre sin la extensión) */
		select?: [number, number];
		run: (value: string) => Promise<void>;
	};
</script>

<script lang="ts">
	import { ui } from '#lib/ui.svelte.ts';

	let { spec, close }: { spec: PromptSpec; close: () => void } = $props();
	// svelte-ignore state_referenced_locally
	let value = $state(spec.value ?? '');
	let busy = $state(false);
	let input: HTMLInputElement | undefined = $state();

	$effect(() => {
		if (!input) return;
		input.focus();
		const [a, b] = spec.select ?? [0, input.value.length];
		input.setSelectionRange(a, b);
	});

	async function submit(e: SubmitEvent) {
		e.preventDefault();
		if (busy || (spec.value !== undefined && !value.trim())) return;
		busy = true;
		try {
			await spec.run(value.trim());
			close();
		} catch (err) {
			ui.error(err);
		} finally {
			busy = false;
		}
	}
</script>

<svelte:window onkeydown={(e) => e.key === 'Escape' && !busy && close()} />

<div class="scrim" role="presentation" onclick={(e) => e.target === e.currentTarget && !busy && close()}>
	<form class="card box" onsubmit={submit} aria-labelledby="pr-title">
		<h2 id="pr-title">{spec.title}</h2>
		{#if spec.value !== undefined}
			<label class="field">
				{#if spec.label}<span class="small muted">{spec.label}</span>{/if}
				<input class="input" bind:this={input} bind:value autocomplete="off" spellcheck="false" maxlength="400" />
			</label>
		{/if}
		{#if spec.hint}<p class="small muted hint">{spec.hint}</p>{/if}
		<div class="acts">
			<button type="button" class="btn btn-ghost" onclick={close} disabled={busy}>Cancelar</button>
			<button class="btn {spec.danger ? 'btn-danger' : 'btn-dark'}" disabled={busy || (spec.value !== undefined && !value.trim())}>{spec.ok}</button>
		</div>
	</form>
</div>

<style>
	.scrim {
		position: fixed;
		inset: 0;
		z-index: 80;
		background: rgb(14 15 18 / 0.45);
		display: grid;
		place-items: center;
		padding: 16px;
	}
	.box {
		width: min(440px, 100%);
		padding: 22px;
		display: grid;
		gap: 14px;
		box-shadow: var(--shadow-pop);
	}
	h2 {
		margin: 0;
		font-size: 18px;
	}
	.field {
		display: grid;
		gap: 6px;
	}
	.hint {
		margin: -4px 0 0;
	}
	.acts {
		display: flex;
		justify-content: flex-end;
		gap: 8px;
	}
</style>
