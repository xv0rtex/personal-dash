<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	import Icon from '#lib/components/Icon.svelte';
	import { fileHref } from '#lib/files.ts';

	// La ruta en migas: Dash / Notas / compra.md (la última no es enlace)
	let { path }: { path: string } = $props();
	const parts = $derived(path ? path.split('/') : []);
	const upTo = (i: number) => parts.slice(0, i + 1).join('/');
</script>

<nav class="crumbs" aria-label="Ruta">
	<a href={fileHref('')} class:cur={parts.length === 0} aria-current={parts.length === 0 ? 'page' : undefined}><Icon name="folder" size={15} />Dash</a>
	{#each parts as p, i}
		<Icon name="next" size={13} />
		{#if i === parts.length - 1}
			<span class="cur" aria-current="page">{p}</span>
		{:else}
			<a href={fileHref(upTo(i))}>{p}</a>
		{/if}
	{/each}
</nav>

<style>
	.crumbs {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 4px;
		font-size: 13.5px;
		color: var(--muted);
		min-width: 0;
	}
	.crumbs :global(svg) {
		flex: none;
	}
	a {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		color: var(--muted);
		text-decoration: none;
		padding: 3px 7px;
		border-radius: 8px;
		max-width: 28ch;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	a:hover {
		background: var(--chip);
		color: var(--ink);
	}
	.cur {
		color: var(--ink);
		font-weight: 600;
		padding: 3px 7px;
		overflow-wrap: anywhere;
	}
</style>
