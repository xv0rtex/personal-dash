<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import Icon from '#lib/components/Icon.svelte';
	import { api } from '#lib/api.ts';
	import { ui } from '#lib/ui.svelte.ts';
	import { timeAgo } from '#lib/time.ts';

	let { data } = $props();

	let name = $state('MacBook');
	let scopes = $state<string[]>(['reminders', 'projects', 'chat']);
	let creating = $state(false);
	let created = $state<{ token: string; name: string } | null>(null);
	let confirmRevoke = $state<number | null>(null);

	const toggle = (s: string) => (scopes = scopes.includes(s) ? scopes.filter((x) => x !== s) : [...scopes, s]);
	const label = (s: string) => data.scopes.find((x) => x.id === s)?.label ?? s;

	async function create(e: SubmitEvent) {
		e.preventDefault();
		creating = true;
		try {
			const r = await api<{ token: string; info: { name: string } }>('/api/tokens', { body: { name, scopes } });
			created = { token: r.token, name: r.info.name };
			await invalidateAll();
		} catch (err) {
			ui.error(err);
		} finally {
			creating = false;
		}
	}

	async function copy() {
		if (!created) return;
		try {
			await navigator.clipboard.writeText(created.token);
			ui.toast('Token copiado');
		} catch {
			ui.toast('No he podido copiarlo: selecciónalo y cópialo a mano', 'error');
		}
	}

	async function revoke(id: number) {
		if (confirmRevoke !== id) {
			confirmRevoke = id;
			setTimeout(() => confirmRevoke === id && (confirmRevoke = null), 4000);
			return;
		}
		confirmRevoke = null;
		try {
			await api('/api/tokens', { method: 'DELETE', body: { id } });
			ui.toast('Token revocado: esa app ya no puede entrar');
			await invalidateAll();
		} catch (e) {
			ui.error(e);
		}
	}

	const active = $derived(data.tokens.filter((t) => !t.revoked_at));
	const revoked = $derived(data.tokens.filter((t) => t.revoked_at));
</script>

<svelte:head><title>Apps y tokens · Ajustes</title></svelte:head>

<div class="page-head">
	<div>
		<h1>Apps y tokens</h1>
		<p>Para que tus apps (una del Mac, atajos…) usen el dashboard sin iniciar sesión. Cada token tiene sus permisos y lo puedes revocar cuando quieras.</p>
	</div>
</div>

<section class="card">
	<h2 class="card-title">Nuevo token</h2>
	{#if created}
		<div class="shown">
			<p class="small"><b>Cópialo ahora:</b> no se vuelve a enseñar. En el Mac guárdalo en el Llavero, no en un fichero.</p>
			<div class="tok">
				<code class="mono">{created.token}</code>
				<button class="btn btn-sm btn-dark" onclick={copy}><Icon name="check" size={14} />Copiar</button>
			</div>
			<button class="btn btn-sm btn-soft" onclick={() => (created = null)}>Hecho, ya lo tengo</button>
		</div>
	{:else}
		<form onsubmit={create} class="new">
			<div class="field">
				<label for="tk-name">Nombre</label>
				<input id="tk-name" class="input" bind:value={name} maxlength="60" required />
			</div>
			<div class="field">
				<span class="label">Qué puede hacer</span>
				<div class="scopes">
					{#each data.scopes as s (s.id)}
						<button type="button" class="pill" aria-pressed={scopes.includes(s.id)} onclick={() => toggle(s.id)}>
							{#if scopes.includes(s.id)}<Icon name="check" size={13} />{/if}{s.label}
						</button>
					{/each}
				</div>
				<span class="tiny muted">El chat puede hacer lo mismo que en la web (crear eventos, recordatorios…); lo delicado sigue pidiendo confirmación.</span>
			</div>
			<div class="row-end">
				<button class="btn btn-dark" disabled={creating || !scopes.length || !name.trim()}><Icon name="key" size={16} />{creating ? 'Creando…' : 'Crear token'}</button>
			</div>
		</form>
	{/if}
</section>

<section class="card">
	<h2 class="card-title">Tokens activos</h2>
	{#if active.length}
		<ul class="rows">
			{#each active as t (t.id)}
				<li>
					<div class="r-main">
						<span class="r-t">{t.name} <span class="mono small muted">{t.prefix}…</span></span>
						<span class="small muted">
							{t.scopes.map(label).join(' · ')} · creado {timeAgo(t.created_at)} ·
							{t.last_used_at ? `usado ${timeAgo(t.last_used_at)}${t.last_ip ? ` desde ${t.last_ip}` : ''}` : 'sin usar todavía'}
						</span>
					</div>
					<button class="btn btn-sm" class:btn-danger={confirmRevoke === t.id} class:btn-soft={confirmRevoke !== t.id} onclick={() => revoke(t.id)}>
						{confirmRevoke === t.id ? '¿Seguro?' : 'Revocar'}
					</button>
				</li>
			{/each}
		</ul>
	{:else}
		<p class="small muted">Ninguno todavía.</p>
	{/if}
	{#if revoked.length}
		<details class="old">
			<summary class="small muted">Revocados ({revoked.length})</summary>
			<ul class="rows">
				{#each revoked as t (t.id)}
					<li class="gone">
						<span class="small">{t.name} <span class="mono muted">{t.prefix}…</span></span>
						<span class="small muted">revocado {timeAgo(t.revoked_at!)}</span>
					</li>
				{/each}
			</ul>
		</details>
	{/if}
</section>

<section class="card">
	<h2 class="card-title">Cómo se usa</h2>
	<p class="small muted lead">Todas las peticiones llevan el token en la cabecera. Por ejemplo, para comprobar que funciona:</p>
	<pre class="mono"><code>curl -H "Authorization: Bearer vida_…" {data.origin}/api/v1</code></pre>
	<ul class="endpoints small">
		<li><code>GET /api/v1/summary</code> lo del notch en una sola petición</li>
		<li><code>GET · POST · PATCH /api/v1/reminders</code> recordatorios: ver, crear, hecho, posponer</li>
		<li><code>GET · POST /api/v1/projects</code>, <code>GET · PATCH /api/v1/projects/&#123;id&#125;</code></li>
		<li><code>POST · PATCH /api/v1/projects/&#123;id&#125;/steps</code>, <code>POST /api/v1/projects/&#123;id&#125;/log</code></li>
		<li><code>POST /api/v1/chat</code> y <code>POST /api/v1/actions/&#123;id&#125;/confirm</code></li>
	</ul>
	<p class="tiny muted">El detalle de cada uno está en <code>docs/api-v1.md</code> del repositorio.</p>
</section>

<style>
	section {
		display: flex;
		flex-direction: column;
		gap: 14px;
	}
	.card-title {
		margin: 0;
	}
	.lead {
		margin: -4px 0 0;
	}
	.new {
		display: flex;
		flex-direction: column;
		gap: 14px;
	}
	.field {
		max-width: 520px;
	}
	.scopes {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
	}
	.scopes .pill {
		display: inline-flex;
		align-items: center;
		gap: 6px;
	}
	.row-end {
		display: flex;
		justify-content: flex-end;
	}
	.shown {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 10px;
	}
	.shown p {
		margin: 0;
	}
	.tok {
		display: flex;
		align-items: center;
		gap: 10px;
		width: 100%;
		padding: 10px 10px 10px 14px;
		border-radius: 14px;
		background: var(--chip);
	}
	.tok code {
		flex: 1;
		min-width: 0;
		overflow-wrap: anywhere;
		font-size: 13px;
		user-select: all;
	}
	.rows {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
	}
	.rows li {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		padding: 10px 0;
		border-top: 1px solid var(--line-soft);
	}
	.rows li:first-child {
		border-top: 0;
	}
	.r-main {
		display: flex;
		flex-direction: column;
		gap: 2px;
		min-width: 0;
	}
	.r-t {
		font-size: 14.5px;
		font-weight: 500;
	}
	.gone {
		opacity: 0.6;
	}
	.old summary {
		cursor: pointer;
	}
	pre {
		margin: 0;
		padding: 12px 14px;
		border-radius: 14px;
		background: var(--chip);
		overflow-x: auto;
		font-size: 12.5px;
	}
	.endpoints {
		margin: 0;
		padding-left: 18px;
		display: flex;
		flex-direction: column;
		gap: 6px;
		line-height: 1.45;
	}
	code {
		font-family: var(--font-mono);
		font-size: 0.92em;
	}
	.endpoints code {
		background: var(--chip);
		padding: 1px 5px;
		border-radius: 5px;
	}
</style>
