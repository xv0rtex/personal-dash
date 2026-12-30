<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	import Icon from './Icon.svelte';
	let { status, text, href }: { status: 'off' | 'error'; text: string; href?: string } = $props();
</script>

<div class="note" class:error={status === 'error'}>
	<Icon name={status === 'error' ? 'warning' : 'link'} size={16} />
	<span>
		{status === 'error' ? 'No se pudo cargar: ' : ''}{text}
		{#if href}<a {href}>Configurar</a>{/if}
	</span>
</div>

<style>
	.note {
		display: flex;
		gap: 10px;
		align-items: flex-start;
		font-size: 13px;
		color: var(--muted);
		background: var(--card-2);
		border: 1.5px dashed var(--line);
		border-radius: 16px;
		padding: 14px;
		line-height: 1.45;
		word-break: break-word;
	}
	.note :global(svg) {
		flex-shrink: 0;
		margin-top: 1px;
	}
	.note.error {
		color: var(--danger-ink);
		border-color: color-mix(in srgb, var(--danger) 35%, transparent);
	}
	a {
		margin-left: 4px;
	}
</style>
