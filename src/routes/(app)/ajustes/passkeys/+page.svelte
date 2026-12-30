<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { startRegistration } from '@simplewebauthn/browser';
	import Icon from '#lib/components/Icon.svelte';
	import { api } from '#lib/api.ts';
	import { ui } from '#lib/ui.svelte.ts';

	let { data } = $props();
	let name = $state('');
	let keyName = $state('Flipper Zero');
	let busy = $state(false);
	let confirmDel = $state<string | null>(null);

	const fmt = (t: number | null) =>
		t ? new Intl.DateTimeFormat('es-ES', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Madrid' }).format(new Date(t)) : 'nunca';

	async function add(e: SubmitEvent, key = false) {
		e.preventDefault();
		busy = true;
		try {
			const optionsJSON = await api('/api/auth/register/options', { body: key ? { key: true } : {} });
			const response = await startRegistration({ optionsJSON: optionsJSON as never });
			await api('/api/auth/register/verify', { body: { response, name: key ? keyName : name } });
			if (key) keyName = 'Flipper Zero';
			else name = '';
			ui.toast(key ? 'Llave añadida: ya puedes entrar con ella desde el login' : 'Passkey añadida');
			await invalidateAll();
		} catch (err) {
			const er = err as { name?: string };
			ui.error(er?.name === 'NotAllowedError' ? 'Cancelado' : er?.name === 'InvalidStateError' ? 'Ese dispositivo ya tiene passkey' : err);
		} finally {
			busy = false;
		}
	}

	async function rename(id: string, current: string) {
		const n = prompt('Nuevo nombre', current);
		if (!n) return;
		try {
			await api(`/api/credentials/${encodeURIComponent(id)}`, { method: 'PATCH', body: { name: n } });
			await invalidateAll();
		} catch (e) {
			ui.error(e);
		}
	}

	async function remove(id: string) {
		if (confirmDel !== id) {
			confirmDel = id;
			return;
		}
		try {
			await api(`/api/credentials/${encodeURIComponent(id)}`, { method: 'DELETE' });
			confirmDel = null;
			await invalidateAll();
		} catch (e) {
			ui.error(e);
		}
	}

	/** «Safari en iPhone», «Chrome en Mac»… a partir del navegador */
	function device(ua: string | null): string {
		if (!ua) return 'Navegador desconocido';
		const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Mac OS X/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : '';
		const br = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Navegador';
		return os ? `${br} en ${os}` : br;
	}

	async function closeSession(id?: string) {
		if (!id && !confirm('¿Cerrar todas las demás sesiones? Tendrás que volver a entrar en esos dispositivos.')) return;
		try {
			const r = await api<{ closed: number }>(`/api/auth/sessions?${id ? `id=${encodeURIComponent(id)}` : 'others=1'}`, { method: 'DELETE' });
			ui.toast(r.closed === 1 ? 'Sesión cerrada' : `${r.closed} sesiones cerradas`);
			await invalidateAll();
		} catch (e) {
			ui.error(e);
		}
	}

	async function logout() {
		await api('/api/auth/logout', { body: {} }).catch(() => {});
		location.href = '/login';
	}
</script>

<svelte:head><title>Passkeys · Ajustes</title></svelte:head>

<div class="page-head">
	<div>
		<h1>Passkeys</h1>
		<p>Ten al menos dos (el móvil y el Mac, o una YubiKey) por si pierdes una. Si te quedas sin ninguna, el SETUP_TOKEN del servidor te deja registrar otra.</p>
	</div>
	<button class="btn" onclick={logout}><Icon name="logout" size={16} />Cerrar sesión</button>
</div>

<section class="card">
	{#each data.creds as c (c.id)}
		<div class="row">
			<div class="ic"><Icon name="key" size={18} /></div>
			<div class="info">
				<span class="name">{c.name}{#if c.kind === 'key'}<span class="badge">Llave U2F</span>{/if}</span>
				<span class="small muted">Creada {fmt(c.created_at)} · último uso {fmt(c.last_used_at)}</span>
			</div>
			<button class="btn btn-sm" onclick={() => rename(c.id, c.name)}>Renombrar</button>
			<button class="btn btn-sm" class:btn-danger={confirmDel === c.id} onclick={() => remove(c.id)} disabled={data.creds.length <= 1}>
				{confirmDel === c.id ? '¿Seguro?' : 'Quitar'}
			</button>
		</div>
	{/each}
</section>

<section class="card sessions">
	<div class="shead">
		<h2 class="card-title">Sesiones abiertas</h2>
		{#if data.sessions.length > 1}<button class="btn btn-sm" onclick={() => closeSession()}>Cerrar las demás</button>{/if}
	</div>
	<p class="small muted">Cada dispositivo donde has entrado. Duran {data.days} días desde el último uso y como mucho {data.maxDays}; quitar una passkey cierra las suyas.</p>
	{#each data.sessions as s (s.id)}
		<div class="row">
			<div class="ic"><Icon name={/iPhone|Android/.test(s.user_agent ?? '') ? 'smartphone' : 'monitor'} size={18} /></div>
			<div class="info">
				<span class="name">{device(s.user_agent)}{#if s.current}<span class="badge">Esta</span>{/if}</span>
				<span class="small muted">Desde {fmt(s.created_at)}{s.credential ? ` · ${s.credential}` : ' · usuario y contraseña'}</span>
			</div>
			{#if !s.current}<button class="btn btn-sm" onclick={() => closeSession(s.id)}>Cerrar</button>{/if}
		</div>
	{/each}
</section>

<form class="card-hero add" onsubmit={add}>
	<div>
		<h2 class="card-title">Añadir otra passkey</h2>
		<p class="small">Hazlo desde el dispositivo que quieras añadir, o elige una llave de seguridad cuando te lo pida el navegador.</p>
	</div>
	<div class="f">
		<label class="sr-only" for="pk">Nombre</label>
		<input id="pk" class="dark" bind:value={name} placeholder="Nombre (YubiKey, Mac…)" required maxlength="60" />
		<button class="btn btn-accent" disabled={busy}>{busy ? 'Esperando…' : 'Añadir'}</button>
	</div>
</form>

<form class="card add-key" onsubmit={(e) => add(e, true)}>
	<div>
		<h2 class="card-title">Plan B: llave de seguridad (Flipper Zero)</h2>
		<p class="small muted">
			Para cuando no tengas el móvil ni el gestor de contraseñas. Vale el Flipper con su app U2F (o una llave U2F antigua), conectado por USB: en el login sale «Entrar con llave de seguridad». Es menos segura que una passkey (no pide PIN ni huella, basta con tenerla y pulsar, y el Flipper guarda la clave en la tarjeta SD), así que guárdalo bien; si lo pierdes, quítalo de aquí.
		</p>
		<p class="small muted">En el Flipper: <em>Apps › USB › U2F</em>, conéctalo y pulsa el botón cuando te lo pida.</p>
	</div>
	<div class="f">
		<label class="sr-only" for="kn">Nombre de la llave</label>
		<input id="kn" class="input" bind:value={keyName} required maxlength="60" />
		<button class="btn btn-dark" disabled={busy}>{busy ? 'Esperando a la llave…' : 'Añadir llave'}</button>
	</div>
</form>

<style>
	.sessions .shead {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 10px;
	}
	.sessions p {
		margin: 4px 0 8px;
	}
	.add-key {
		display: flex;
		flex-direction: column;
		gap: 14px;
	}
	.add-key p {
		margin: 4px 0 0;
		line-height: 1.5;
	}
	.badge {
		margin-left: 8px;
		font-size: 11px;
		font-weight: 600;
		padding: 2px 8px;
		border-radius: 99px;
		background: var(--chip);
		color: var(--muted);
		vertical-align: 1px;
	}
	.row {
		display: flex;
		align-items: center;
		gap: 14px;
		padding: 14px 0;
		flex-wrap: wrap;
	}
	.row + .row {
		border-top: 1px solid var(--line-soft);
	}
	.ic {
		width: 42px;
		height: 42px;
		border-radius: 12px;
		background: var(--chip);
		display: grid;
		place-items: center;
	}
	.info {
		flex: 1 1 200px;
		display: flex;
		flex-direction: column;
	}
	.name {
		font-weight: 600;
	}
	.add {
		display: flex;
		flex-direction: column;
		gap: 16px;
		padding: 24px;
	}
	.add p {
		margin: 4px 0 0;
		color: var(--hero-muted);
	}
	.f {
		display: flex;
		gap: 8px;
		flex-wrap: wrap;
	}
	.dark {
		flex: 1 1 220px;
		height: 44px;
		border-radius: 12px;
		border: 1px solid var(--hero-line);
		background: var(--hero-chip);
		color: var(--hero-ink);
		padding: 0 14px;
	}
</style>
