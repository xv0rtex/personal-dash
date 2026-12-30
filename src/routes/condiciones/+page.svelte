<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	let { data } = $props();
</script>

<svelte:head>
	<title>Condiciones del servicio · dash.</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<main class="priv">
	<h1 class="serif">Condiciones del servicio</h1>
	<p class="muted small">Última actualización: 30 de noviembre de 2026</p>

	<p>
		Este es un dashboard personal y privado. Solo lo usa su dueño: no hay registro abierto, no se ofrece a terceros y no tiene
		ningún coste.
	</p>

	<h2>Uso</h2>
	<p>
		El acceso está limitado a su dueño mediante passkey. Cualquier otro uso, intento de acceso o uso automatizado no autorizado está
		prohibido.
	</p>

	<h2>Servicios de Google</h2>
	<p>
		Si conectas Google Calendar, la app usa ese acceso solo para mostrar tus eventos y crear o cambiar los que le pidas. Puedes retirar el
		acceso cuando quieras desde
		<a href="https://myaccount.google.com/permissions" rel="noopener noreferrer" target="_blank">myaccount.google.com/permissions</a> o desde los
		ajustes del dashboard. El tratamiento de los datos se explica en la <a href="/privacidad">política de privacidad</a>.
	</p>

	<h2>Sin garantías</h2>
	<p>
		El servicio se ofrece tal cual, sin garantías de disponibilidad ni de funcionamiento. Su dueño no responde de pérdidas de datos,
		interrupciones o errores derivados de su uso.
	</p>

	<h2>Cambios</h2>
	<p>Estas condiciones pueden cambiar en cualquier momento; la fecha de arriba indica la última versión.</p>

	{#if data.email}
		<h2>Contacto</h2>
		<p>Para cualquier duda: <a href="mailto:{data.email}">{data.email}</a>.</p>
	{/if}
</main>

<style>
	.priv {
		max-width: 680px;
		margin: 0 auto;
		padding: 48px 20px 64px;
		line-height: 1.6;
		font-size: 15px;
	}
	h1 {
		font-size: 42px;
		line-height: 1.05;
		margin: 0 0 6px;
	}
	h2 {
		font-size: 17px;
		margin: 28px 0 6px;
	}
	p {
		margin: 0 0 12px;
	}
	a {
		color: var(--link);
	}
</style>
