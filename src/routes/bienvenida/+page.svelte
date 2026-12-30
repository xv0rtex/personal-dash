<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	import { goto, invalidateAll } from '$app/navigation';
	import { api } from '#lib/api.ts';
	import { ui } from '#lib/ui.svelte.ts';
	import Icon from '#lib/components/Icon.svelte';
	import type { FeatureId } from '#lib/features.ts';
	import { LANGS } from '#lib/i18n/index.ts';
	import type { Check } from '#lib/server/diagnostics.ts';

	let { data } = $props();

	// Tres pasos: qué quieres usar, comprobar que lo conectado responde y por dónde empezar
	let step = $state(0);
	const STEPS = ['Hola', 'Funciones', 'Conexiones', 'Listo'];

	const groups = $derived([...new Set(data.states.map((s) => s.group))].map((g) => ({ name: g, items: data.states.filter((s) => s.group === g) })));
	const on = $derived(data.states.filter((s) => s.on));
	let busy = $state<FeatureId | null>(null);
	async function toggle(id: FeatureId, v: boolean) {
		busy = id;
		try {
			await api('/api/features', { method: 'PUT', body: { [id]: v } });
			await invalidateAll();
		} catch (e) {
			ui.error(e);
		} finally {
			busy = null;
		}
	}

	let checks = $state<Check[]>([]);
	let checking = $state(false);
	async function check() {
		checking = true;
		try {
			checks = (await api<{ checks: Check[] }>('/api/diagnostics')).checks;
		} catch (e) {
			ui.error(e);
		} finally {
			checking = false;
		}
	}
	// Lo que importa aquí: lo que falla o hay que revisar, y lo que ya va
	const problems = $derived(checks.filter((c) => c.state === 'error' || c.state === 'warn'));
	const fine = $derived(checks.filter((c) => c.state === 'ok'));

	function go(n: number) {
		step = n;
		if (n === 2 && !checks.length) check();
		window.scrollTo({ top: 0 });
	}

	async function setLang(lang: string) {
		if (lang === data.lang) return;
		try {
			await api('/api/prefs', { method: 'PUT', body: { lang } });
			location.reload();
		} catch (e) {
			ui.error(e);
		}
	}

	let closing = $state(false);
	async function finish(to = '/') {
		closing = true;
		try {
			await api('/api/setup', { method: 'PUT', body: { done: true } });
			await goto(to, { invalidateAll: true });
		} catch (e) {
			ui.error(e);
			closing = false;
		}
	}

	const NEXT: { href: string; label: string; desc: string; f?: FeatureId }[] = [
		{ href: '/ajustes/passkeys', label: 'Añade otra passkey', desc: 'Desde un segundo dispositivo, por si pierdes esta.' },
		{ href: '/ajustes/integraciones', label: 'Conecta Google Calendar', desc: 'Y elige tema y colores.' },
		{ href: '/ajustes/traslados', label: 'Tus sitios', desc: 'Casa, trabajo… para saber a qué hora salir.', f: 'traslados' },
		{ href: '/ajustes/habitos', label: 'Tus hábitos', desc: 'Cambia los de ejemplo por los tuyos.', f: 'habitos' },
		{ href: '/ajustes/noticias', label: 'Tus fuentes de noticias', desc: 'Los RSS que quieras leer.', f: 'noticias' },
		{ href: '/ajustes/correo', label: 'Tus cuentas de correo', desc: 'Gmail, Proton, Microsoft 365 o IMAP.', f: 'correo' },
		{ href: '/ajustes/avisos', label: 'Tus avisos', desc: 'Qué te avisa y por dónde.' }
	];
	const next = $derived(NEXT.filter((n) => !n.f || data.states.find((s) => s.id === n.f)?.on));
</script>

<svelte:head><title>Bienvenida</title></svelte:head>

<main class="wrap">
	<header class="top">
		<span class="logo"><span></span></span>
		<ol class="steps" aria-label="Pasos">
			{#each STEPS as s, i}
				<li class:on={i === step} class:past={i < step}><button onclick={() => go(i)} disabled={i > step + 1}>{s}</button></li>
			{/each}
		</ol>
		<button class="skip" onclick={() => finish()} disabled={closing}>Saltar</button>
	</header>

	{#if step === 0}
		<section class="card hello">
			<h1 class="serif">Hola{data.name ? `, ${data.name}` : ''}.</h1>
			<p class="lead">
				Esto es tu dashboard: tu día, tu calendario, tus proyectos y Claude, en un sitio que es solo tuyo. En dos minutos lo dejamos a tu medida: eliges qué partes quieres, comprobamos que lo
				que has conectado responde y te digo por dónde empezar.
			</p>
			{#if !data.claude}
				<p class="warn"><Icon name="warning" size={15} /> <span>Claude aún no está configurado (falta <code>CLAUDE_CODE_OAUTH_TOKEN</code> en el <code>.env</code>): el resto funciona, pero sin resumen ni asistente.</span></p>
			{/if}
			<div class="lang" translate="no">
				{#each LANGS as l (l.id)}
					<button class="pill" class:active={data.lang === l.id} onclick={() => setLang(l.id)}>{l.label}</button>
				{/each}
			</div>
			<div class="acts"><button class="btn btn-dark" onclick={() => go(1)}>Empezar</button></div>
		</section>
	{:else if step === 1}
		<section class="card">
			<h2>¿Qué quieres usar?</h2>
			<p class="muted lead">
				Hoy, el calendario y el chat con Claude van siempre. Enciende solo lo que vayas a usar: lo demás no aparece por ningún lado, y lo puedes cambiar cuando quieras en Ajustes ›
				Funciones.
			</p>
			{#each groups as g (g.name)}
				<h3>{g.name}</h3>
				<ul class="feats">
					{#each g.items as s (s.id)}
						<li class:sub={!!s.parent}>
							<div class="what">
								<span class="name">{s.label}</span>
								<span class="small muted">{s.desc}</span>
								{#if s.parentOff}
									<span class="small note">Enciende antes «{data.states.find((x) => x.id === s.parent)?.label}».</span>
								{:else if s.needs && s.ready === false}
									<span class="small note" class:warnc={s.on}>{s.on ? 'Encendida, pero falta configurar' : 'Necesita'} {s.needs}.</span>
								{/if}
							</div>
							<label class="switch">
								<input type="checkbox" checked={s.on} disabled={busy !== null || s.parentOff} onchange={(e) => toggle(s.id, e.currentTarget.checked)} aria-label="{s.on ? 'Apagar' : 'Encender'} {s.label}" />
								<span class="track" aria-hidden="true"></span>
							</label>
						</li>
					{/each}
				</ul>
			{/each}
			<div class="acts">
				<button class="btn btn-soft" onclick={() => go(0)}>Atrás</button>
				<button class="btn btn-dark" onclick={() => go(2)}>Seguir · {on.length} encendidas</button>
			</div>
		</section>
	{:else if step === 2}
		<section class="card">
			<h2>¿Responde todo?</h2>
			<p class="muted lead">Llamo a cada servicio que has configurado en el <code>.env</code>. Lo que no uses, ni caso: se queda apagado.</p>
			{#if checking && !checks.length}
				<p class="muted small">Comprobando…</p>
			{:else}
				{#if problems.length}
					<ul class="checks">
						{#each problems as c (c.id)}
							<li class={c.state}>
								<span class="st">!</span>
								<div>
									<b>{c.name}</b>
									<p class="small muted">{c.detail}</p>
									{#if c.fix}<p class="small">{c.fix}</p>{/if}
								</div>
							</li>
						{/each}
					</ul>
				{:else if checks.length}
					<p class="allok"><Icon name="check" size={16} stroke={3} /> Todo lo que has configurado responde.</p>
				{/if}
				{#if fine.length}
					<p class="small muted okline">Bien: {fine.map((c) => c.name).join(', ')}.</p>
				{/if}
			{/if}
			<p class="small muted">Los cambios del <code>.env</code> se aplican con <code>docker compose up -d</code>. Esto mismo lo tienes siempre en Ajustes › Diagnóstico.</p>
			<div class="acts">
				<button class="btn btn-soft" onclick={() => go(1)}>Atrás</button>
				<button class="btn btn-soft" onclick={check} disabled={checking}>{checking ? 'Comprobando…' : 'Comprobar otra vez'}</button>
				<button class="btn btn-dark" onclick={() => go(3)}>Seguir</button>
			</div>
		</section>
	{:else}
		<section class="card">
			<h2>Listo</h2>
			<p class="muted lead">Ya puedes entrar. Si quieres dejarlo fino del todo, esto es lo siguiente (ahora o cuando te venga bien):</p>
			<ul class="next">
				{#each next as n (n.href)}
					<li>
						<button onclick={() => finish(n.href)} disabled={closing}>
							<span><b>{n.label}</b><span class="small muted">{n.desc}</span></span>
							<Icon name="arrow" size={15} />
						</button>
					</li>
				{/each}
			</ul>
			<p class="small muted tips">Dos atajos: <kbd>⌘K</kbd> para apuntar o buscar cualquier cosa y <kbd>⌘J</kbd> para hablar con Claude.</p>
			<div class="acts">
				<button class="btn btn-soft" onclick={() => go(2)}>Atrás</button>
				<button class="btn btn-dark" onclick={() => finish()} disabled={closing}>Entrar al dashboard</button>
			</div>
		</section>
	{/if}
</main>

<style>
	.wrap {
		max-width: 760px;
		margin: 0 auto;
		padding: 24px 16px 60px;
		display: grid;
		gap: 18px;
	}
	.top {
		display: flex;
		align-items: center;
		gap: 14px;
	}
	.logo {
		width: 36px;
		height: 36px;
		border-radius: 11px;
		background: var(--ink);
		display: grid;
		place-items: center;
		flex: none;
	}
	.logo span {
		width: 13px;
		height: 13px;
		border-radius: 4px;
		background: var(--accent, #d4f23c);
	}
	.steps {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		gap: 4px;
		flex: 1;
		overflow-x: auto;
	}
	.steps button {
		border: 0;
		background: transparent;
		color: var(--muted);
		font: inherit;
		font-size: 13.5px;
		padding: 6px 10px;
		border-radius: 999px;
		cursor: pointer;
	}
	.steps button:disabled {
		cursor: default;
		opacity: 0.6;
	}
	.steps .past button {
		color: var(--ink);
	}
	.steps .on button {
		background: var(--ink);
		color: var(--bg);
	}
	.skip {
		border: 0;
		background: transparent;
		color: var(--muted);
		font: inherit;
		font-size: 13px;
		text-decoration: underline;
		cursor: pointer;
	}
	.hello {
		padding-block: 36px;
	}
	.lang {
		display: flex;
		gap: 6px;
		margin-top: 16px;
	}
	h1 {
		margin: 0 0 10px;
		font-size: 44px;
		font-weight: 400;
	}
	h2 {
		margin: 0 0 6px;
		font-size: 22px;
	}
	h3 {
		margin: 18px 0 2px;
		font-size: 12px;
		text-transform: uppercase;
		letter-spacing: 0.06em;
		color: var(--muted);
	}
	.lead {
		margin: 0 0 8px;
		font-size: 15px;
		line-height: 1.55;
		max-width: 64ch;
	}
	.small {
		margin: 0;
	}
	code,
	kbd {
		font-family: var(--font-mono);
		font-size: 0.9em;
	}
	.warn {
		display: flex;
		gap: 8px;
		align-items: flex-start;
		font-size: 14px;
		color: var(--danger-ink);
		margin: 12px 0 0;
	}
	.acts {
		display: flex;
		gap: 8px;
		justify-content: flex-end;
		flex-wrap: wrap;
		margin-top: 20px;
	}
	.feats,
	.checks,
	.next {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.feats li {
		display: flex;
		align-items: center;
		gap: 16px;
		padding: 11px 0;
	}
	.feats li + li {
		border-top: 1px solid var(--line-soft);
	}
	.feats li.sub {
		padding-left: 18px;
	}
	.what {
		flex: 1;
		min-width: 0;
		display: grid;
		gap: 2px;
	}
	.name {
		font-weight: 600;
		font-size: 15px;
	}
	.note {
		color: var(--muted);
	}
	.note.warnc {
		color: var(--danger-ink);
	}
	.switch {
		position: relative;
		flex: none;
		width: 44px;
		height: 26px;
		cursor: pointer;
	}
	.switch input {
		position: absolute;
		inset: 0;
		opacity: 0;
		margin: 0;
		cursor: pointer;
		z-index: 1;
		width: 100%;
		height: 100%;
	}
	.track {
		position: absolute;
		inset: 0;
		pointer-events: none;
		border-radius: 999px;
		background: var(--line);
		transition: background 0.15s;
	}
	.track::after {
		content: '';
		position: absolute;
		top: 3px;
		left: 3px;
		width: 20px;
		height: 20px;
		border-radius: 50%;
		background: var(--card);
		box-shadow: 0 1px 3px rgb(0 0 0 / 0.25);
		transition: transform 0.15s;
	}
	.switch input:checked + .track {
		background: var(--ink);
	}
	.switch input:checked + .track::after {
		transform: translateX(18px);
	}
	.switch input:focus-visible + .track {
		outline: 2px solid var(--ink);
		outline-offset: 2px;
	}
	.checks {
		display: grid;
		gap: 12px;
		margin: 12px 0;
	}
	.checks li {
		display: grid;
		grid-template-columns: 22px minmax(0, 1fr);
		gap: 10px;
		font-size: 14px;
	}
	.st {
		width: 22px;
		height: 22px;
		border-radius: 50%;
		display: grid;
		place-items: center;
		font-size: 12px;
		font-weight: 700;
		background: #f3c969;
		color: #3b2c00;
	}
	.error .st {
		background: var(--danger-ink);
		color: #fff;
	}
	.checks p {
		overflow-wrap: anywhere;
	}
	.allok {
		display: flex;
		gap: 8px;
		align-items: center;
		font-weight: 600;
		margin: 12px 0;
	}
	.okline {
		margin: 0 0 12px;
	}
	.next {
		display: grid;
		gap: 8px;
		margin: 12px 0;
	}
	.next button {
		width: 100%;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		text-align: left;
		border: 1px solid var(--line);
		background: var(--card);
		color: var(--ink);
		border-radius: 14px;
		padding: 12px 14px;
		font: inherit;
		cursor: pointer;
	}
	.next button:hover {
		background: var(--chip);
	}
	.next button > span {
		display: grid;
		gap: 2px;
	}
	.tips {
		margin-top: 8px;
	}
	@media (max-width: 600px) {
		h1 {
			font-size: 34px;
		}
	}
</style>
