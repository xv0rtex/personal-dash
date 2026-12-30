<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	import { page } from '$app/state';
	import { afterNavigate, goto, invalidateAll } from '$app/navigation';
	import { onMount } from 'svelte';
	import Credit from '#lib/components/Credit.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import Assistant from '#lib/components/Assistant.svelte';
	import EventDialog from '#lib/components/EventDialog.svelte';
	import ProjectDialog from '#lib/components/ProjectDialog.svelte';
	import TodoDialog from '#lib/components/TodoDialog.svelte';
	import QuickAdd from '#lib/components/QuickAdd.svelte';
	import { ui } from '#lib/ui.svelte.ts';
	import { api } from '#lib/api.ts';
	import { longDate } from '#lib/time.ts';

	let { data, children } = $props();
	// Lo que diga la cookie (el render del servidor es síncrono: vale para esta petición)
	// svelte-ignore state_referenced_locally
	ui.hideMoney = data.hideMoney;

	const HOY = { href: '/', label: 'Hoy', icon: 'grid' };
	const CAL = { href: '/calendario', label: 'Calendario', icon: 'calendar' };
	const PROY = { href: '/proyectos', label: 'Proyectos', icon: 'folder' };
	const CASA = { href: '/casa', label: 'Casa', icon: 'home' };
	const CORREO = { href: '/correo', label: 'Correo', icon: 'inbox' };
	// Gastos solo si está conectada tu web de gastos
	const nav = $derived([
		HOY,
		CAL,
		...(data.flags.mail ? [CORREO] : []),
		...(data.features.habitos ? [{ href: '/objetivos', label: 'Objetivos', icon: 'habit' }, { href: '/entreno', label: 'Entreno', icon: 'bolt' }] : []),
		...(data.features.proyectos ? [PROY] : []),
		...(data.flags.gastos ? [{ href: '/gastos', label: 'Gastos', icon: 'grid' }] : []),
		...(data.features.noticias ? [{ href: '/noticias', label: 'Noticias', icon: 'news' }] : []),
		...(data.flags.cerebro ? [{ href: '/cerebro', label: 'Cerebro', icon: 'sparkle' }] : []),
		// En Casa van también los recordatorios y el homelab
		...(data.features.casa || data.features.recordatorios || data.features.homelab ? [CASA] : []),
		...(data.features.archivos ? [{ href: '/archivos', label: 'Archivos', icon: 'folder' }] : [])
	]);
	// En el móvil caben 5: lo de cada día abajo y el resto en «Más»
	const mobileNav = $derived([
		HOY,
		CAL,
		null,
		data.flags.mail ? CORREO : (nav.find((n) => n !== HOY && n !== CAL) ?? { href: '/ajustes', label: 'Ajustes', icon: 'sliders' })
	]);
	const moreNav = $derived([
		...nav.filter((n) => !mobileNav.some((m) => m?.href === n.href)),
		{ href: '/ajustes', label: 'Ajustes', icon: 'sliders' }
	]);
	let moreOpen = $state(false);
	const moreActive = $derived(moreNav.some((n) => active(n.href)));
	afterNavigate(() => (moreOpen = false));

	const active = (href: string) =>
		href === '/' ? page.url.pathname === '/' : page.url.pathname.startsWith(href);

	let inbox = $state('');
	let inboxEl: HTMLInputElement | undefined = $state();
	let sending = $state(false);

	async function submitInbox(e: SubmitEvent) {
		e.preventDefault();
		const text = inbox.trim();
		if (!text) return;
		if (text.startsWith('?')) {
			ui.ask(text.slice(1).trim());
			inbox = '';
			return;
		}
		sending = true;
		try {
			await api('/api/todos', { body: { summary: text } });
			inbox = '';
			ui.toast('Apuntado en recordatorios');
			await invalidateAll();
		} catch (err) {
			ui.error(err);
		} finally {
			sending = false;
		}
	}

	async function logout() {
		await api('/api/auth/logout', { body: {} }).catch(() => {});
		location.href = '/login';
	}

	// El mismo número, en el icono de la app (iPhone, si están activadas las notificaciones)
	$effect(() => {
		const n = data.unread;
		if ('setAppBadge' in navigator) (n ? navigator.setAppBadge(n) : navigator.clearAppBadge()).catch(() => {});
	});

	onMount(() => {
		// Ha llegado una notificación con la app abierta: que se vea ya en la campana
		const onPush = (e: MessageEvent) => e.data === 'aviso' && invalidateAll();
		navigator.serviceWorker?.addEventListener('message', onPush);
		const onKey = (e: KeyboardEvent) => {
			if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
				e.preventDefault();
				if (window.matchMedia('(min-width: 900px)').matches) inboxEl?.focus();
				else ui.quickAddOpen = true;
			}
			if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'j') {
				e.preventDefault();
				ui.assistantOpen = !ui.assistantOpen;
			}
		};
		window.addEventListener('keydown', onKey);
		// Sin zoom con los dedos: Safari ignora user-scalable=no, así que cortamos el gesto
		const noGesture = (e: Event) => e.preventDefault();
		const noPinch = (e: TouchEvent) => {
			if (e.touches.length > 1) e.preventDefault();
		};
		for (const ev of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(ev, noGesture);
		document.addEventListener('touchmove', noPinch, { passive: false });
		// Refresco suave cada 5 min si la pestaña está visible
		const iv = setInterval(() => {
			if (document.visibilityState === 'visible' && !ui.assistantOpen) invalidateAll();
		}, 5 * 60_000);
		const onVis = () => document.visibilityState === 'visible' && invalidateAll();
		document.addEventListener('visibilitychange', onVis);
		return () => {
			navigator.serviceWorker?.removeEventListener('message', onPush);
			window.removeEventListener('keydown', onKey);
			for (const ev of ['gesturestart', 'gesturechange', 'gestureend']) document.removeEventListener(ev, noGesture);
			document.removeEventListener('touchmove', noPinch);
			document.removeEventListener('visibilitychange', onVis);
			clearInterval(iv);
		};
	});
</script>

<div class="shell">
	{#if data.demo}
		<p class="demo-bar">Demo con datos de ejemplo · solo lectura · <a href="https://github.com/xv0rtex/personal-dash" target="_blank" rel="noopener">Instálalo en tu servidor</a></p>
	{/if}
	<header class="top">
		<a class="brand" href="/" aria-label="Inicio">
			<span class="logo"><span></span></span>
			<span class="brand-text">
				<span class="brand-name">dash.</span>
				<span class="brand-date">{longDate(data.today)}</span>
			</span>
		</a>

		<nav class="pills" aria-label="Secciones">
			{#each nav as n}
				<a href={n.href} class:active={active(n.href)} aria-current={active(n.href) ? 'page' : undefined}>{n.label}</a>
			{/each}
		</nav>

		<div class="tools">
			{#if data.features.recordatorios}
			<form class="inbox" onsubmit={submitInbox}>
				<label class="sr-only" for="inbox">Apuntar en el inbox</label>
				<Icon name="plus" size={18} />
				<input
					id="inbox"
					bind:this={inboxEl}
					bind:value={inbox}
					placeholder="Apunta algo…"
					title="Apunta en recordatorios. Empieza por ? para preguntárselo a Claude"
					autocomplete="off"
					disabled={sending}
				/>
				<kbd class="mono">⌘K</kbd>
			</form>
			{/if}
			{#if data.flags.call}
				<a class="btn btn-icon call-btn" href="/llamada" aria-label="Llamar a Claude" title="Llamar a Claude"><Icon name="phone" /></a>
			{/if}
			{#if data.flags.claude}
				<button class="btn btn-dark claude-btn" onclick={() => (ui.assistantOpen = true)} aria-label="Abrir Claude">
					<span class="dot" style="background: var(--accent)"></span><span class="claude-label">Claude</span>
				</button>
			{/if}
			<a class="btn btn-icon bell" href="/avisos" aria-label={data.unread ? `Avisos: ${data.unread} sin leer` : 'Avisos'} class:on={active('/avisos')}>
				<Icon name="bell" />
				{#if data.unread}<span class="count mono" aria-hidden="true">{data.unread > 99 ? '99+' : data.unread}</span>{/if}
			</a>
			<a class="btn btn-icon" href="/ajustes" aria-label="Ajustes" class:on={page.url.pathname.startsWith('/ajustes')}>
				<Icon name="sliders" />
			</a>
			<button class="btn btn-icon desktop-only" onclick={logout} aria-label="Cerrar sesión">
				<Icon name="lock" />
			</button>
		</div>
	</header>

	<main class="content">
		{@render children()}
	</main>
	<Credit />

	<nav class="bottom" aria-label="Navegación">
		{#each mobileNav as n}
			{#if n}
				<a href={n.href} class:active={active(n.href)} aria-label={n.label} aria-current={active(n.href) ? 'page' : undefined}>
					<Icon name={n.icon} size={21} />
				</a>
			{:else}
				<button class="plus" onclick={() => (ui.quickAddOpen = true)} aria-label="Añadir rápido">
					<Icon name="plus" size={22} stroke={2.2} />
				</button>
			{/if}
		{/each}
		<button class:active={moreActive || moreOpen} onclick={() => (moreOpen = !moreOpen)} aria-label="Más secciones" aria-expanded={moreOpen} aria-controls="more-sheet">
			<Icon name={moreOpen ? 'close' : 'more'} size={22} stroke={2.4} />
		</button>
	</nav>

	{#if moreOpen}
		<button class="more-scrim" aria-label="Cerrar" tabindex="-1" onclick={() => (moreOpen = false)}></button>
		<div class="more-sheet" id="more-sheet" role="dialog" aria-label="Más secciones">
			<div class="more-grid">
				{#each moreNav as n}
					<a href={n.href} class:active={active(n.href)} aria-current={active(n.href) ? 'page' : undefined}>
						<Icon name={n.icon} size={20} /><span>{n.label}</span>
					</a>
				{/each}
				{#if data.flags.call}
					<a href="/llamada" class:active={active('/llamada')}><Icon name="phone" size={20} /><span>Llamar</span></a>
				{/if}
			</div>
			<button class="more-out" onclick={logout}><Icon name="lock" size={16} />Cerrar sesión</button>
		</div>
	{/if}
</div>

<svelte:window onkeydown={(e) => e.key === 'Escape' && moreOpen && (moreOpen = false)} />

{#if data.flags.claude}<Assistant voice={data.flags.voice} />{/if}
<EventDialog />
<ProjectDialog />
<TodoDialog />
<QuickAdd claude={data.flags.claude} todos={data.features.recordatorios} projects={data.features.proyectos} />

<style>
	.demo-bar {
		margin: 0 0 10px;
		padding: 7px 14px;
		border-radius: 999px;
		background: var(--ink);
		color: var(--bg);
		font-size: 12.5px;
		text-align: center;
	}
	.demo-bar a {
		color: inherit;
	}
	.shell {
		min-height: 100dvh;
		max-width: 1360px;
		margin: 0 auto;
		padding: calc(24px + env(safe-area-inset-top)) 24px 56px;
		display: flex;
		flex-direction: column;
		gap: 20px;
	}
	.top {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 16px;
		flex-wrap: wrap;
	}
	.brand {
		display: flex;
		align-items: center;
		gap: 14px;
		color: inherit;
		text-decoration: none;
	}
	.logo {
		width: 40px;
		height: 40px;
		border-radius: 12px;
		background: var(--hero);
		display: grid;
		place-items: center;
		flex-shrink: 0;
	}
	.logo span {
		width: 14px;
		height: 14px;
		border-radius: 4px;
		background: var(--accent);
	}
	.brand-text {
		display: flex;
		flex-direction: column;
	}
	.brand-name {
		font-weight: 600;
		font-size: 15px;
		letter-spacing: -0.01em;
	}
	.brand-date {
		font-size: 13px;
		color: var(--muted);
	}
	.pills {
		display: flex;
		gap: 4px;
		background: var(--card);
		border: 1px solid var(--line);
		border-radius: 999px;
		padding: 4px;
	}
	.pills a {
		text-decoration: none;
		padding: 10px 18px;
		border-radius: 999px;
		color: var(--ink);
		font-size: 14px;
		transition: background 0.15s;
	}
	.pills a:hover {
		background: var(--chip);
	}
	.pills a.active {
		background: var(--ink);
		color: var(--bg);
		font-weight: 500;
	}
	.tools {
		display: flex;
		align-items: center;
		gap: 10px;
	}
	.tools .on {
		background: var(--ink);
		color: var(--bg);
	}
	.bell {
		position: relative;
	}
	.count {
		position: absolute;
		top: -8px;
		right: -8px;
		min-width: 18px;
		height: 18px;
		padding: 0 4px;
		border-radius: 99px;
		display: grid;
		place-items: center;
		background: var(--accent);
		color: var(--on-accent);
		border: 2px solid var(--bg);
		box-sizing: content-box;
		font-size: 10.5px;
		font-weight: 600;
		line-height: 1;
	}
	.inbox {
		display: flex;
		align-items: center;
		gap: 10px;
		background: var(--card);
		border: 1px solid var(--line);
		border-radius: 14px;
		padding: 0 14px;
		height: 46px;
		width: 320px;
		color: var(--muted);
	}
	.inbox:focus-within {
		border-color: var(--ink);
	}
	.inbox input {
		flex: 1;
		border: 0;
		outline: 0;
		background: transparent;
		font-size: 14px;
		color: var(--ink);
		min-width: 0;
	}
	kbd {
		font-size: 12px;
		color: var(--muted);
		border: 1px solid var(--line);
		border-radius: 6px;
		padding: 2px 6px;
	}
	.claude-btn {
		height: 46px;
	}
	.tools .btn {
		height: 46px;
	}
	.tools .btn-icon {
		width: 46px;
	}
	.content {
		display: flex;
		flex-direction: column;
		gap: 20px;
		min-width: 0;
	}
	.bottom {
		display: none;
	}

	@media (max-width: 1200px) {
		.inbox {
			width: 200px;
		}
		.inbox kbd {
			display: none;
		}
		.brand-text {
			display: none;
		}
	}
	@media (max-width: 1060px) and (min-width: 900px) {
		.inbox {
			display: none;
		}
	}
	@media (max-width: 1440px) {
		.pills a {
			padding: 10px 13px;
		}
		.inbox {
			width: 220px;
		}
	}

	@media (max-width: 899px) {
		.shell {
			padding: calc(16px + env(safe-area-inset-top)) 16px calc(120px + env(safe-area-inset-bottom));
			gap: 16px;
		}
		.pills,
		.inbox,
		.desktop-only {
			display: none;
		}
		.brand-name {
			display: none;
		}
		.logo {
			width: 36px;
			height: 36px;
		}
		.tools .btn {
			height: 44px;
		}
		.claude-label {
			display: none;
		}
		.claude-btn {
			width: 44px;
			padding: 0;
		}
		.bottom {
			position: fixed;
			left: 16px;
			right: 16px;
			bottom: calc(16px + env(safe-area-inset-bottom));
			height: 68px;
			background: #15161a;
			border-radius: 24px;
			display: flex;
			align-items: center;
			justify-content: space-around;
			padding: 0 8px;
			z-index: 40;
			box-shadow: 0 18px 40px -16px rgb(21 22 26 / 0.55);
		}
		:global([data-theme='dark']) .bottom,
		.bottom {
			border: 1px solid #2a2b31;
		}
		.bottom a,
		.bottom button {
			width: 52px;
			height: 52px;
			border-radius: 18px;
			display: grid;
			place-items: center;
			color: #b9b8b2;
			border: 0;
			background: transparent;
		}
		.bottom a.active {
			background: var(--accent);
			color: #15161a;
		}
		.bottom .plus {
			background: #26272c;
			color: #fff;
		}
		.bottom button.active {
			background: #26272c;
			color: var(--accent);
		}
		.more-scrim {
			position: fixed;
			inset: 0;
			z-index: 38;
			border: 0;
			background: rgb(10 10 12 / 0.35);
			backdrop-filter: blur(2px);
		}
		.more-sheet {
			position: fixed;
			left: 16px;
			right: 16px;
			bottom: calc(96px + env(safe-area-inset-bottom));
			z-index: 39;
			background: #15161a;
			border: 1px solid #2a2b31;
			border-radius: 24px;
			padding: 12px;
			display: flex;
			flex-direction: column;
			gap: 8px;
			box-shadow: 0 24px 50px -20px rgb(0 0 0 / 0.6);
			animation: up 0.16s ease-out;
		}
		.more-grid {
			display: grid;
			grid-template-columns: repeat(3, 1fr);
			gap: 6px;
		}
		.more-grid a {
			display: flex;
			flex-direction: column;
			align-items: center;
			justify-content: center;
			gap: 6px;
			min-height: 72px;
			border-radius: 16px;
			color: #d6d5cf;
			text-decoration: none;
			font-size: 13px;
			background: #1d1e23;
		}
		.more-grid a.active {
			background: var(--accent);
			color: #15161a;
		}
		.more-out {
			display: flex;
			align-items: center;
			justify-content: center;
			gap: 8px;
			height: 44px;
			border: 0;
			border-radius: 14px;
			background: transparent;
			color: #9a9993;
			font: inherit;
			font-size: 13px;
		}
		@keyframes up {
			from {
				transform: translateY(10px);
				opacity: 0;
			}
		}
		@media (prefers-reduced-motion: reduce) {
			.more-sheet {
				animation: none;
			}
		}
	}
	@media (min-width: 900px) {
		.more-scrim,
		.more-sheet {
			display: none;
		}
	}
</style>
