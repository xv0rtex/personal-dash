<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	let { data } = $props();
</script>

<svelte:head>
	<title>Privacidad · dash.</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<main class="priv">
	<h1 class="serif">Política de privacidad</h1>
	<p class="muted small">Última actualización: 14 de octubre de 2026</p>

	<p>
		Este es un dashboard personal y privado. Solo lo usa su dueño: no hay registro abierto ni otros usuarios.
	</p>

	<h2>Qué datos de Google usa</h2>
	<p>
		Si conectas Google Calendar, la app lee y modifica los eventos de tus calendarios para mostrarlos en el dashboard y crear o cambiar eventos
		cuando se lo pides. No accede a ningún otro dato de tu cuenta de Google.
	</p>

	<h2>Dónde se guardan</h2>
	<p>
		Los datos se guardan en el propio servidor del dashboard, que administra su dueño. No se venden, no se comparten con terceros ni se usan
		para publicidad. El acceso a Google se guarda como un token que puedes revocar en cualquier momento desde
		<a href="https://myaccount.google.com/permissions" rel="noopener noreferrer" target="_blank">myaccount.google.com/permissions</a> o desconectándolo
		en los ajustes del dashboard.
	</p>

	<h2>Uso de la información de las API de Google</h2>
	<p>
		El uso y la transferencia a cualquier otra aplicación de la información recibida de las API de Google se ajustan a la
		<a href="https://developers.google.com/terms/api-services-user-data-policy" rel="noopener noreferrer" target="_blank">Política de datos de usuario de los servicios de las API de Google</a>,
		incluidos los requisitos de uso limitado.
	</p>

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
