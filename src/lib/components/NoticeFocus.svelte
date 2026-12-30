<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	// El aviso que acabas de tocar en el móvil, con sus botones en grande: hecho o para luego
	import Icon from './Icon.svelte';
	import { hhmm } from '#lib/time.ts';
	import type { InboxItem } from '#lib/server/inbox.ts';

	let { n, send }: { n: InboxItem; send: (body: Record<string, unknown>, done?: string) => Promise<void> } = $props();

	let busy = $state(false);
	const LATER = { hora: 'En 1 hora', noche: 'Esta noche', manana: 'Mañana' };
	async function run(body: Record<string, unknown>) {
		busy = true;
		await send(body);
		busy = false;
	}
</script>

<section class="card" aria-label="El aviso que has tocado">
	<span class="muted small" translate="no">{n.title}</span>
	<p class="text" class:done={n.result && !n.ops.length} translate="no">{n.body || n.title}</p>
	{#if n.result && !n.ops.length}
		<p class="result small" role="status"><Icon name="check" size={14} /><span>{n.result}</span></p>
	{:else}
		<div class="ops" class:one={n.ops.length === 1}>
			{#each n.ops as b, i (b.op)}
				<button class="btn {i === 0 ? 'btn-dark' : 'btn-soft'}" onclick={() => run({ op: 'act', id: n.id, action: b.op })} disabled={busy}>{#if n.ops.length === 1}<Icon name="check" size={18} />{/if}{b.text}</button>
			{/each}
		</div>
		{#if n.snooze.length}
			<div class="later">
				{#each n.snooze as s (s.op)}
					<button class="btn btn-soft" onclick={() => run({ op: 'snooze', id: n.id, when: s.op })} disabled={busy}>
						<span>{LATER[s.op]}</span><span class="mono tiny muted">{hhmm(new Date(s.at))}</span>
					</button>
				{/each}
			</div>
		{/if}
	{/if}
	{#if n.path && !n.path.startsWith('/avisos')}<a class="small go" href={n.path}>Abrir</a>{/if}
</section>

<style>
	section {
		display: flex;
		flex-direction: column;
		gap: 12px;
	}
	p {
		margin: 0;
	}
	.text {
		font-size: 20px;
		font-weight: 500;
		line-height: 1.35;
		white-space: pre-line;
		overflow-wrap: anywhere;
		margin-bottom: 4px;
	}
	.text.done {
		color: var(--muted);
	}
	.result {
		display: flex;
		align-items: center;
		gap: 6px;
	}
	.ops {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 8px;
	}
	.ops.one {
		grid-template-columns: minmax(0, 1fr);
	}
	.ops .btn {
		height: auto;
		min-height: 52px;
		padding: 8px 12px;
		justify-content: center;
		white-space: normal;
	}
	.go {
		align-self: flex-start;
		color: var(--muted);
	}
	.later {
		display: grid;
		grid-auto-flow: column;
		grid-auto-columns: minmax(0, 1fr);
		gap: 8px;
	}
	.later .btn {
		height: 56px;
		padding: 0 6px;
		flex-direction: column;
		justify-content: center;
		gap: 2px;
	}
</style>
