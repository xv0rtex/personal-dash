<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	import { page } from '$app/state';

	let { children } = $props();
	const TABS = [
		{ href: '/objetivos', label: 'Hábitos', as: undefined },
		{ href: '/objetivos/libros', label: 'Libros', as: undefined },
		{ href: '/objetivos/pelis', label: 'Pelis', as: undefined },
		{ href: '/objetivos/experiencias', label: 'Experiencias', as: undefined },
		{ href: '/objetivos/diario', label: 'Diario', as: 'Diario personal' }
	];
</script>

<div class="head">
	<h1 class="serif">Objetivos</h1>
	<nav class="tabs" aria-label="Objetivos">
		{#each TABS as t (t.href)}
			<a href={t.href} aria-current={page.url.pathname === t.href ? 'page' : undefined} data-sveltekit-noscroll data-i18n-as={t.as}>{t.label}</a>
		{/each}
	</nav>
</div>

{@render children()}

<style>
	.head {
		display: flex;
		justify-content: space-between;
		align-items: flex-end;
		gap: 16px;
	}
	h1 {
		margin: 0;
		font-size: 52px;
		line-height: 1;
	}
	.tabs {
		display: flex;
		gap: 4px;
		padding: 4px;
		background: var(--card);
		border: 1px solid var(--line);
		border-radius: 16px;
	}
	.tabs a {
		display: grid;
		place-items: center;
		height: 44px;
		padding: 0 18px;
		border-radius: 12px;
		font-size: 14px;
		font-weight: 500;
		color: var(--ink);
		text-decoration: none;
		white-space: nowrap;
	}
	.tabs a[aria-current] {
		background: var(--ink);
		color: var(--bg);
	}
	@media (max-width: 899px) {
		.head {
			flex-direction: column;
			align-items: stretch;
		}
		h1 {
			font-size: 40px;
		}
		.tabs {
			gap: 0;
		}
		.tabs a {
			flex: 1 1 auto;
			padding: 0 7px;
			font-size: 13px;
		}
	}
</style>
