<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	// Aviso de autoría. NOTICE.md pide conservarlo en copias y versiones modificadas (AGPL, sección 7 b).
	let { center = false }: { center?: boolean } = $props();
</script>

<footer class="credit" class:center>
	<a href="https://github.com/xv0rtex" target="_blank" rel="noopener author">© 2026 xv0rtex</a>
	<span aria-hidden="true">·</span>
	<a href="/licencia">Licencia y código</a>
</footer>

<style>
	.credit {
		display: flex;
		justify-content: flex-end;
		gap: 6px;
		margin-top: auto;
		padding: 4px 6px 0;
		font-size: 12px;
		color: var(--muted);
	}
	.center {
		justify-content: center;
	}
	a {
		color: inherit;
		text-decoration: none;
	}
	a:hover {
		text-decoration: underline;
	}
	@media (max-width: 899px) {
		.credit {
			justify-content: center;
		}
		/* Más zona para el dedo sin que ocupe más */
		a {
			padding: 8px 2px;
			margin: -8px 0;
		}
	}
</style>
