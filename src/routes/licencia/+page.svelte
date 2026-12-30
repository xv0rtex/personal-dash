<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<svelte:head>
	<title>Licencia y código · dash.</title>
</svelte:head>

<main class="lic">
	<a class="back" href="/">‹ Volver</a>
	<h1 class="serif">Licencia y código</h1>
	<p class="who">© 2026 <a href="https://github.com/xv0rtex" target="_blank" rel="noopener author">xv0rtex</a></p>

	<p>dash. es software libre: puedes usarlo, copiarlo, modificarlo y compartirlo según la licencia GNU AGPL, versión 3.</p>
	<p>Si lo compartes o dejas que otras personas usen una versión modificada, tienes que ofrecerles su código, conservar la autoría de xv0rtex y decir que la has cambiado.</p>
	<p>Se ofrece sin ninguna garantía.</p>

	<ul>
		<li><a href="https://github.com/xv0rtex/personal-dash" target="_blank" rel="noopener">Código fuente</a></li>
		<li><a href="https://github.com/xv0rtex/personal-dash/blob/main/LICENSE" target="_blank" rel="noopener license">Texto de la licencia</a></li>
		<li><a href="https://github.com/xv0rtex/personal-dash/blob/main/NOTICE.md" target="_blank" rel="noopener">Autoría y condiciones añadidas</a></li>
	</ul>
</main>

<style>
	.lic {
		max-width: 620px;
		margin: 0 auto;
		padding: calc(48px + env(safe-area-inset-top)) 20px 64px;
		line-height: 1.6;
		font-size: 15px;
	}
	.back {
		font-size: 14px;
		color: var(--muted);
		text-decoration: none;
	}
	h1 {
		font-size: 42px;
		line-height: 1.05;
		margin: 20px 0 8px;
	}
	.who {
		color: var(--muted);
		margin: 0 0 24px;
	}
	p {
		margin: 0 0 12px;
	}
	ul {
		margin: 24px 0 0;
		padding: 0;
		list-style: none;
		border-top: 1px solid var(--line);
	}
	li {
		border-bottom: 1px solid var(--line);
	}
	li a {
		display: block;
		padding: 14px 0;
		color: var(--ink);
	}
</style>
