<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	import { startAuthentication, startRegistration, browserSupportsWebAuthn } from '@simplewebauthn/browser';
	import { onMount } from 'svelte';
	import { api } from '#lib/api.ts';
	import Credit from '#lib/components/Credit.svelte';
	import Icon from '#lib/components/Icon.svelte';

	let { data } = $props();

	let busy = $state(false);
	let message = $state('');
	let token = $state('');
	let deviceName = $state(guessDevice());
	let supported = $state(true);
	let usePassword = $state(false);
	let username = $state('');
	let password = $state('');
	let setup = $derived(data.setup && !usePassword);

	function guessDevice() {
		if (typeof navigator === 'undefined') return 'Passkey';
		const ua = navigator.userAgent;
		if (/iPhone/.test(ua)) return 'iPhone';
		if (/iPad/.test(ua)) return 'iPad';
		if (/Mac/.test(ua)) return 'Mac';
		if (/Android/.test(ua)) return 'Android';
		if (/Windows/.test(ua)) return 'Windows';
		return 'Passkey';
	}

	onMount(() => {
		supported = browserSupportsWebAuthn();
		deviceName = guessDevice();
	});

	function explain(e: unknown) {
		const err = e as { name?: string; message?: string };
		if (err?.name === 'NotAllowedError') return 'Cancelado o tiempo agotado. Vuelve a intentarlo.';
		if (err?.name === 'InvalidStateError') return 'Esta passkey ya está registrada.';
		return err?.message ?? 'Algo ha fallado.';
	}

	/** key: con la llave de seguridad U2F (el Flipper) en vez de con passkey */
	async function login(key = false) {
		busy = true;
		message = '';
		try {
			const optionsJSON = await api('/api/auth/login/options', { body: key ? { key: true } : {} });
			const response = await startAuthentication({ optionsJSON: optionsJSON as never });
			await api('/api/auth/login/verify', { body: { response } });
			location.href = '/';
		} catch (e) {
			message = explain(e);
		} finally {
			busy = false;
		}
	}

	async function passwordLogin(event: SubmitEvent) {
		event.preventDefault();
		busy = true;
		message = '';
		try {
			await api('/api/auth/password', { body: { username, password } });
			location.href = '/';
		} catch (e) {
			message = explain(e);
			password = '';
		} finally {
			busy = false;
		}
	}

	async function register(event: SubmitEvent) {
		event.preventDefault();
		busy = true;
		message = '';
		try {
			const optionsJSON = await api('/api/auth/register/options', { body: { token } });
			const response = await startRegistration({ optionsJSON: optionsJSON as never });
			await api('/api/auth/register/verify', { body: { response, name: deviceName, token } });
			location.href = '/';
		} catch (e) {
			message = explain(e);
		} finally {
			busy = false;
		}
	}
</script>

<svelte:head>
	<title>Entrar · dash.</title>
	<meta name="theme-color" content="#15161A" />
</svelte:head>

<main class="login">
	<div class="brand">
		<span class="logo"><span></span></span>
		<span class="name">dash.</span>
	</div>

	<section class="center">
		<div class="orb" class:busy>
			<div class="orb-inner"><Icon name={setup ? 'key' : usePassword ? 'lock' : 'fingerprint'} size={46} stroke={1.8} /></div>
		</div>
		{#if setup}
			<h1 class="serif">{data.firstRun ? 'Primera' : 'Nueva'} <em>passkey</em></h1>
			<p>
				{data.firstRun
					? 'Aún no hay ninguna passkey. Introduce el SETUP_TOKEN del servidor para registrar la primera.'
					: 'Recuperación: con el SETUP_TOKEN del servidor puedes registrar una passkey nueva.'}
			</p>
		{:else}
			<h1 class="serif">{#if data.name}Hola de nuevo, <em>{data.name}</em>{:else}Hola de <em>nuevo</em>{/if}</h1>
			<p>{usePassword ? 'Entra con tu usuario y contraseña.' : 'Entra con Face ID, Touch ID o tu llave de seguridad.'}</p>
		{/if}
	</section>

	<section class="actions">
		{#if usePassword}
			<form onsubmit={passwordLogin}>
				<label class="sr-only" for="user">Usuario</label>
				<input id="user" class="dark-input" name="username" autocomplete="username" autocapitalize="none" spellcheck="false" placeholder="Usuario" bind:value={username} required />
				<label class="sr-only" for="pass">Contraseña</label>
				<input id="pass" class="dark-input" name="password" type="password" autocomplete="current-password" placeholder="Contraseña" bind:value={password} required />
				<button class="primary" disabled={busy || !username || !password}>
					<Icon name="lock" size={20} /> {busy ? 'Entrando…' : 'Entrar'}
				</button>
			</form>
			<button class="link plain" onclick={() => ((usePassword = false), (message = ''))}>
				{data.firstRun ? 'Volver' : 'Entrar con passkey'}
			</button>
		{:else if !supported}
			<p class="msg">Este navegador no soporta passkeys.</p>
		{:else if setup}
			<form onsubmit={register}>
				<label class="sr-only" for="token">Token de configuración</label>
				<input id="token" class="dark-input" type="password" autocomplete="off" placeholder="SETUP_TOKEN" bind:value={token} required />
				<label class="sr-only" for="device">Nombre del dispositivo</label>
				<input id="device" class="dark-input" placeholder="Nombre (p. ej. iPhone)" bind:value={deviceName} required maxlength="60" />
				<button class="primary" disabled={busy || !token}>
					<Icon name="key" size={20} /> {busy ? 'Esperando al dispositivo…' : 'Crear passkey'}
				</button>
			</form>
			{#if !data.firstRun}
				<a class="link" href="/login">Volver</a>
			{/if}
		{:else}
			<button class="primary" onclick={() => login()} disabled={busy}>
				<Icon name="key" size={20} /> {busy ? 'Esperando al dispositivo…' : 'Entrar con passkey'}
			</button>
			{#if data.hasKeys}
				<button class="link plain" onclick={() => login(true)} disabled={busy}>Entrar con llave física</button>
			{/if}
		{/if}
		{#if data.passwordLogin && !usePassword && (!data.setup || data.firstRun)}
			<button class="link plain" onclick={() => ((usePassword = true), (message = ''))}>Entrar con usuario y contraseña</button>
		{/if}
		{#if message}<p class="msg" role="alert">{message}</p>{/if}
		<div class="foot">
			<span class="mono">{data.host}</span>
			{#if !setup && !usePassword}<a class="link" href="/login?setup">¿Perdiste tus passkeys?</a>{/if}
		</div>
		<Credit center />
	</section>
</main>

<style>
	.login {
		min-height: 100dvh;
		background: #15161a;
		color: #f3f2ee;
		display: flex;
		flex-direction: column;
		justify-content: space-between;
		padding: calc(48px + env(safe-area-inset-top)) 24px calc(32px + env(safe-area-inset-bottom));
		max-width: 480px;
		margin: 0 auto;
		gap: 32px;
	}
	:global(body):has(.login) {
		background: #15161a;
	}
	.brand {
		display: flex;
		align-items: center;
		gap: 12px;
	}
	.logo {
		width: 40px;
		height: 40px;
		border-radius: 12px;
		background: #26272c;
		display: grid;
		place-items: center;
	}
	.logo span {
		width: 14px;
		height: 14px;
		border-radius: 4px;
		background: var(--accent);
	}
	.name {
		font-weight: 600;
	}
	.center {
		display: flex;
		flex-direction: column;
		align-items: center;
		text-align: center;
		gap: 24px;
	}
	.orb {
		width: 148px;
		height: 148px;
		border-radius: 44px;
		background: #1e1f24;
		border: 1px solid #2e2f35;
		display: grid;
		place-items: center;
	}
	.orb-inner {
		width: 96px;
		height: 96px;
		border-radius: 30px;
		background: var(--accent);
		color: #15161a;
		display: grid;
		place-items: center;
		transition: transform 0.3s ease;
	}
	.orb.busy .orb-inner {
		animation: pulse 1.2s ease-in-out infinite;
	}
	@keyframes pulse {
		50% {
			transform: scale(0.92);
		}
	}
	h1 {
		margin: 0;
		font-size: 44px;
		line-height: 1.05;
	}
	h1 em {
		color: var(--accent);
	}
	p {
		margin: 0;
		color: #b9b8b2;
		max-width: 340px;
		line-height: 1.5;
	}
	.actions,
	form {
		display: flex;
		flex-direction: column;
		gap: 12px;
	}
	.primary {
		height: 58px;
		border: 0;
		border-radius: 18px;
		background: var(--accent);
		color: #15161a;
		font-size: 16px;
		font-weight: 600;
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 10px;
	}
	.dark-input {
		height: 52px;
		border-radius: 16px;
		border: 1px solid #3a3b40;
		background: #1e1f24;
		color: #fff;
		padding: 0 16px;
		font-size: 15px;
	}
	.dark-input:focus {
		outline: none;
		border-color: var(--accent);
	}
	.msg {
		color: #ffb4a2;
		text-align: center;
		font-size: 14px;
		max-width: none;
	}
	.foot {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 12px;
		padding-top: 8px;
		font-size: 12px;
		color: #8e8d87;
	}
	.link {
		color: #b9b8b2;
		font-size: 13px;
		text-align: center;
	}
	.link:hover {
		color: #fff;
	}
	.plain {
		background: none;
		border: 0;
		padding: 6px;
		cursor: pointer;
		font: inherit;
		font-size: 14px;
	}
</style>
