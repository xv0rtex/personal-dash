<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	import { page } from '$app/state';
	import Icon from '#lib/components/Icon.svelte';
	import type { FeatureId, FeatureMap } from '#lib/features.ts';

	let { children } = $props();
	let navEl: HTMLElement | undefined = $state();
	// En el móvil la lista va en una fila que se desliza: que se vea la pestaña en la que estás
	$effect(() => {
		page.url.pathname;
		const a = navEl?.querySelector<HTMLElement>('a.active');
		if (!navEl || !a || navEl.scrollWidth <= navEl.clientWidth) return;
		navEl.scrollTo({ left: a.offsetLeft - (navEl.clientWidth - a.offsetWidth) / 2, behavior: 'instant' });
	});
	// Cada apartado sale solo si su función está encendida (Ajustes › Funciones)
	const all: { href: string; label: string; f?: FeatureId }[] = [
		{ href: '/ajustes/funciones', label: 'Funciones' },
		{ href: '/ajustes/traslados', label: 'Traslados', f: 'traslados' },
		{ href: '/ajustes/avisos', label: 'Avisos' },
		{ href: '/ajustes/tars', label: 'TARS' },
		{ href: '/ajustes/llamadas', label: 'Llamadas', f: 'llamadas' },
		{ href: '/ajustes/memoria', label: 'Memoria', f: 'memoria' },
		{ href: '/ajustes/mac', label: 'Tu Mac', f: 'mac' },
		{ href: '/ajustes/servidores', label: 'Servidores', f: 'homelab' },
		{ href: '/ajustes/correo', label: 'Correo', f: 'correo' },
		{ href: '/ajustes/universidad', label: 'Universidad', f: 'uni' },
		{ href: '/ajustes/habitos', label: 'Hábitos', f: 'habitos' },
		{ href: '/ajustes/freno', label: 'Freno al scroll', f: 'freno' },
		{ href: '/ajustes/cuentas', label: 'Cuentas atrás', f: 'cuentas' },
		{ href: '/ajustes/noticias', label: 'Fuentes de noticias', f: 'noticias' },
		{ href: '/ajustes/integraciones', label: 'Integraciones y aspecto' },
		{ href: '/ajustes/passkeys', label: 'Passkeys y sesión' },
		{ href: '/ajustes/apps', label: 'Apps y tokens', f: 'apps' },
		{ href: '/ajustes/consumo', label: 'Consumo' },
		{ href: '/ajustes/diagnostico', label: 'Diagnóstico' }
	];
	const items = $derived(all.filter((i) => !i.f || (page.data.features as FeatureMap | undefined)?.[i.f] !== false));
</script>

<div class="wrap">
	<aside>
		<a class="back" href="/"><Icon name="back" size={14} />Volver a Hoy</a>
		<span class="serif title">Ajustes</span>
		<nav aria-label="Ajustes" bind:this={navEl}>
			{#each items as i}
				<a href={i.href} class:active={page.url.pathname === i.href} aria-current={page.url.pathname === i.href ? 'page' : undefined}>{i.label}</a>
			{/each}
		</nav>
	</aside>
	<div class="main">{@render children()}</div>
</div>

<style>
	.wrap {
		display: flex;
		flex-wrap: wrap;
		gap: 20px;
		align-items: flex-start;
	}
	aside {
		flex: 1 1 240px;
		max-width: 280px;
		background: var(--card);
		border: 1px solid var(--line);
		border-radius: var(--radius-xl);
		padding: 20px;
		display: flex;
		flex-direction: column;
		gap: 4px;
		position: sticky;
		top: 20px;
	}
	.back {
		display: flex;
		align-items: center;
		gap: 8px;
		text-decoration: none;
		color: var(--muted);
		font-size: 13px;
		padding: 4px 8px 16px;
	}
	.title {
		font-size: 34px;
		padding: 0 8px 12px;
	}
	nav {
		display: flex;
		flex-direction: column;
		gap: 2px;
	}
	nav a {
		text-decoration: none;
		color: var(--ink);
		border-radius: 14px;
		padding: 12px 14px;
		font-size: 14px;
	}
	nav a:hover {
		background: var(--chip);
	}
	nav a.active {
		background: var(--ink);
		color: var(--bg);
		font-weight: 500;
	}
	.main {
		flex: 999 1 560px;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 20px;
	}
	.main :global(.page-head) {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		align-items: flex-end;
		gap: 16px;
	}
	.main :global(.page-head h1) {
		margin: 0;
		font-family: var(--font-serif);
		font-weight: 400;
		font-size: 52px;
		line-height: 1;
		letter-spacing: -0.02em;
	}
	.main :global(.page-head p) {
		margin: 6px 0 0;
		font-size: 15px;
		color: var(--muted);
		max-width: 640px;
		line-height: 1.5;
	}
	@media (max-width: 899px) {
		aside {
			position: static;
			max-width: none;
			min-width: 0;
			width: 100%;
			flex-basis: 100%;
			padding: 14px;
		}
		.title {
			display: none;
		}
		.back {
			padding-bottom: 10px;
		}
		nav {
			flex-direction: row;
			overflow-x: auto;
			scrollbar-width: none;
			gap: 6px;
			position: relative;
			margin: 0 -14px;
			padding: 0 14px;
			scroll-padding: 0 14px;
			/* difumina los bordes: se nota que hay más pestañas */
			mask-image: linear-gradient(90deg, transparent, #000 12px, #000 calc(100% - 24px), transparent);
		}
		nav::-webkit-scrollbar {
			display: none;
		}
		nav::after {
			content: '';
			flex: 0 0 14px;
		}
		nav a {
			white-space: nowrap;
			padding: 10px 14px;
			background: var(--chip);
			border-radius: 999px;
			font-size: 13px;
		}
		.main :global(.page-head h1) {
			font-size: 40px;
		}
	}
</style>
