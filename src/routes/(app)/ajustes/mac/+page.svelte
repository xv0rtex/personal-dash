<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import Icon from '#lib/components/Icon.svelte';
	import { api } from '#lib/api.ts';
	import { ui } from '#lib/ui.svelte.ts';

	let { data } = $props();
	const s = $derived(data.status);
	const st = $derived(s.ok ? s : null);

	// Mientras estás aquí se refresca solo (para ver al Mac pedir conectarse y cómo va)
	$effect(() => {
		const t = setInterval(() => invalidateAll(), 5000);
		return () => clearInterval(t);
	});

	// ---- Claude en el Mac (MCP) ----
	let mcpNew = $state<{ token: string; config: string } | null>(null);
	let mcpBusy = $state(false);
	let mcpCopied = $state(false);
	const stamp = (ms: number | null) => (ms ? new Date(ms).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');
	async function mcpGenerate() {
		if (data.mcp.active && !confirm('El token de ahora dejará de valer y tendrás que poner el nuevo en el Mac. ¿Seguro?')) return;
		mcpBusy = true;
		try {
			mcpNew = await api<{ token: string; config: string }>('/api/mcp-mac', { method: 'POST' });
			await invalidateAll();
		} catch (e) {
			ui.error(e);
		} finally {
			mcpBusy = false;
		}
	}
	async function mcpRevoke() {
		if (!confirm('Claude en el Mac dejará de ver el dashboard. ¿Seguro?')) return;
		try {
			await api('/api/mcp-mac', { method: 'DELETE' });
			mcpNew = null;
			await invalidateAll();
		} catch (e) {
			ui.error(e);
		}
	}
	async function mcpCopy() {
		if (!mcpNew) return;
		try {
			await navigator.clipboard.writeText(mcpNew.config);
			mcpCopied = true;
			setTimeout(() => (mcpCopied = false), 2000);
		} catch {
			ui.error('No he podido copiarlo: selecciónalo y cópialo a mano');
		}
	}

	let copied = $state(false);
	async function copyId() {
		if (!st) return;
		try {
			await navigator.clipboard.writeText(st.myId);
			copied = true;
			setTimeout(() => (copied = false), 1600);
		} catch {
			ui.toast('No he podido copiarlo: selecciónalo a mano', 'error');
		}
	}

	let manual = $state('');
	let busy = $state(false);
	async function link(id: string, name?: string) {
		busy = true;
		try {
			await api('/api/sync/devices', { body: { id, name } });
			manual = '';
			ui.toast('Mac vinculado: acepta la carpeta «Dash» en el Mac');
			await invalidateAll();
		} catch (e) {
			ui.error(e);
		} finally {
			busy = false;
		}
	}
	let asking = $state<string | null>(null);
	async function unlink(id: string, pending = false) {
		try {
			await api('/api/sync/devices', { method: 'DELETE', body: { id, pending } });
			asking = null;
			ui.toast(pending ? 'Rechazado' : 'Desvinculado');
			await invalidateAll();
		} catch (e) {
			ui.error(e);
		}
	}

	const size = (b: number) =>
		b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} KB` : b < 1024 ** 3 ? `${(b / 1024 / 1024).toFixed(1).replace('.', ',')} MB` : `${(b / 1024 ** 3).toFixed(2).replace('.', ',')} GB`;
	function ago(iso: string | null) {
		if (!iso) return 'nunca';
		const d = new Date(iso);
		const min = Math.round((Date.now() - d.getTime()) / 60_000);
		if (min < 1) return 'ahora mismo';
		if (min < 60) return `hace ${min} min`;
		if (min < 24 * 60) return `hace ${Math.round(min / 60)} h`;
		return `el ${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
	}
	const STATE: Record<string, string> = {
		idle: 'Al día',
		scanning: 'Mirando cambios…',
		'scan-waiting': 'Esperando para mirar cambios…',
		syncing: 'Sincronizando…',
		'sync-preparing': 'Preparando la sincronización…',
		'sync-waiting': 'Esperando para sincronizar…',
		error: 'Con errores',
		unknown: 'Arrancando…'
	};
</script>

<svelte:head><title>Tu Mac · Ajustes</title></svelte:head>

<div class="page-head">
	<div>
		<h1>Tu Mac</h1>
		<p>
			La carpeta <strong>Dash</strong> se sincroniza con tu Mac en los dos sentidos, con Syncthing. Dentro, <strong>Proyectos</strong> son los proyectos del taller (lo que cambie Claude lo ves en el Mac y lo que cambies tú en el Mac lo ve Claude) y <strong>Archivos</strong> lo que mandas con «Al Mac» desde el chat, Telegram o las llamadas.
		</p>
	</div>
</div>

{#if !s.ok}
	<section class="card note" class:err={s.configured}>
		<Icon name={s.configured ? 'warning' : 'link'} size={18} />
		<div>
			{#if s.configured}
				<strong>No llego a Syncthing</strong>
				<p class="small muted">{s.error}. Arráncalo con <code>docker compose up -d --build</code>.</p>
			{:else}
				<strong>Falta configurarlo</strong>
				<p class="small muted">Pon <code>SYNCTHING_API_KEY</code> en el <code>.env</code> (genera una con <code>openssl rand -hex 24</code>) y haz <code>docker compose up -d --build</code>.</p>
			{/if}
		</div>
	</section>
{:else if st}
	{#each st.pending as p (p.id)}
		<section class="card-accent pending">
			<div>
				<strong>«{p.name}» quiere conectarse</strong>
				<p class="small mono pid">{p.id}</p>
				<p class="small">Desde {p.address}. Si es tu Mac, vincúlalo y le compartiré la carpeta Dash.</p>
			</div>
			<div class="row">
				<button class="btn btn-soft" onclick={() => unlink(p.id, true)}>No es mío</button>
				<button class="btn btn-dark" onclick={() => link(p.id, p.name)} disabled={busy}>Vincular</button>
			</div>
		</section>
	{/each}

	{#if st.devices.length}
		<section class="card">
			<h2 class="card-title">Dispositivos vinculados</h2>
			{#each st.devices as d (d.id)}
				<div class="dev">
					<span class="dot" class:on={d.connected}></span>
					<div class="info">
						<strong translate="no">{d.name}</strong>
						<span class="small muted">
							{#if d.connected}
								Conectado{d.completion !== null ? ` · ${d.completion >= 100 ? 'tiene todo' : `tiene el ${d.completion}%${d.needBytes ? ` (faltan ${size(d.needBytes)})` : ''}`}` : ''}
							{:else}
								Desconectado · visto {ago(d.lastSeen)}{d.completion !== null && d.completion < 100 ? ` · cuando se conecte recibirá ${d.needBytes ? size(d.needBytes) : 'lo pendiente'}` : ''}
							{/if}
						</span>
						{#if !d.shared}<span class="small warn">No tiene compartida la carpeta Dash</span>{/if}
					</div>
					{#if asking === d.id}
						<div class="row">
							<button class="btn btn-sm btn-danger" onclick={() => unlink(d.id)}>Desvincular</button>
							<button class="btn btn-sm btn-ghost" onclick={() => (asking = null)}>No</button>
						</div>
					{:else}
						<button class="btn btn-sm btn-ghost" onclick={() => (asking = d.id)}>Quitar</button>
					{/if}
				</div>
			{/each}
		</section>
	{/if}

	<section class="card">
		<h2 class="card-title">La carpeta Dash</h2>
		<div class="stats">
			<div><span class="lbl">Estado</span><strong>{STATE[st.folder.state] ?? st.folder.state}</strong></div>
			<div><span class="lbl">Archivos</span><strong class="mono">{st.folder.files}</strong></div>
			<div><span class="lbl">Tamaño</span><strong class="mono">{size(st.folder.bytes)}</strong></div>
			{#if st.folder.needFiles}<div><span class="lbl">Por recibir</span><strong class="mono">{st.folder.needFiles}</strong></div>{/if}
		</div>
		{#if st.folder.conflicts.length}
			<div class="conflicts">
				<strong class="small"><Icon name="warning" size={14} /> {st.folder.conflicts.length === 1 ? 'Un archivo' : `${st.folder.conflicts.length} archivos`} con conflicto</strong>
				<p class="small muted">Se cambiaron en los dos sitios antes de sincronizarse. Syncthing no pisa nada: deja la otra versión al lado con «sync-conflict» en el nombre. Ábrelas en el Mac, quédate con la buena y borra la otra.</p>
				<ul class="small mono">
					{#each st.folder.conflicts as c}<li>Dash/{c}</li>{/each}
				</ul>
			</div>
		{/if}
		<p class="small muted">
			No se sincronizan las dependencias ni lo que se rehace solo (node_modules, .venv, cachés) ni .git. Lo que se borra o se sobrescribe desde el otro lado se guarda 14 días en la carpeta oculta <code>.stversions</code>, por si acaso.
		</p>
	</section>

	<section class="card">
		<h2 class="card-title">{st.devices.length ? 'Vincular otro Mac' : 'Vincular tu Mac'}</h2>
		<ol class="steps">
			<li>
				Instala Syncthing en el Mac: <code>brew install --cask syncthing</code> (o la app de <a href="https://syncthing.net/downloads/" target="_blank" rel="noopener noreferrer">syncthing.net</a>). Ábrelo: sale un icono en la barra de menú → <em>Open Web UI</em>.
			</li>
			<li>
				En el Mac, <em>Add Remote Device</em> y pega el ID del dashboard:
				<span class="myid">
					<code class="mono">{st.myId}</code>
					<button class="btn btn-sm btn-soft" onclick={copyId}><Icon name={copied ? 'check' : 'link'} size={14} />{copied ? 'Copiado' : 'Copiar'}</button>
				</span>
			</li>
			<li>En unos segundos aparecerá aquí arriba pidiendo conectarse: dale a <strong>Vincular</strong>. Después puede tardar hasta un minuto en verse «Conectado».</li>
			<li>El Mac te preguntará si quieres la carpeta <strong>Dash</strong>: acéptala y elige dónde (por ejemplo, <code>~/Dash</code>).</li>
		</ol>
		<details>
			<summary class="small">¿No aparece? Pega aquí el ID de tu Mac</summary>
			<form
				class="manual"
				onsubmit={(e) => {
					e.preventDefault();
					link(manual, 'Mac');
				}}
			>
				<label class="sr-only" for="mac-id">ID de tu Mac</label>
				<input id="mac-id" class="input mono" bind:value={manual} placeholder="XXXXXXX-XXXXXXX-…" autocomplete="off" spellcheck="false" />
				<button class="btn btn-dark" disabled={busy || manual.trim().length < 50}>Vincular</button>
			</form>
			<p class="tiny muted">En el Mac: <em>Actions › Show ID</em>.</p>
		</details>
		<p class="small muted">
			En casa va directo; fuera, por los repetidores de Syncthing (cifrado de punta a punta). Si en casa va lento, en el Mac edita el dispositivo «Dashboard» y en <em>Addresses</em> pon <code>tcp://IP-de-tu-servidor:22000, dynamic</code>.
		</p>
	</section>
{/if}

<section class="card" aria-labelledby="h-mcp">
	<h2 id="h-mcp" class="card-title">Claude en el Mac</h2>
	<p class="small muted">
		Conecta la app de Claude de tu ordenador al dashboard (MCP): verá tus proyectos, su progreso, las fechas y tu agenda para decirte qué falta y proponerte planes, y cuando terminéis un paso lo marcará y lo apuntará en el diario. Lo que
		apunte para recordar va a tu cerebro (<span class="mono">inbox-claude</span>). No ve tu correo ni puede llamarte ni tocar la casa.
	</p>
	{#if mcpNew}
		<ol class="steps">
			<li>
				En el Mac abre <code>~/Library/Application Support/Claude/claude_desktop_config.json</code> (en la app: <em>Ajustes › Desarrollador › Editar configuración</em>) y pega esto (si ya tienes otros servidores, añade solo el bloque
				<code>dashboard</code> dentro de <code>mcpServers</code>):
				<pre class="conf mono" translate="no">{mcpNew.config}</pre>
				<button class="btn btn-sm btn-soft" onclick={mcpCopy}><Icon name={mcpCopied ? 'check' : 'link'} size={14} />{mcpCopied ? 'Copiado' : 'Copiar'}</button>
			</li>
			<li>Cierra la app de Claude del todo (⌘Q) y vuelve a abrirla. En el chat, el icono de herramientas debe mostrar «dashboard».</li>
			<li>Pruébalo: «¿Qué me queda por hacer en mis proyectos esta semana?»</li>
		</ol>
		<p class="tiny muted">El token solo se enseña ahora. Si lo pierdes, genera otro (el de antes deja de valer). Hace falta Node en el Mac (<code>brew install node</code>).</p>
	{:else if data.mcp.active}
		<p class="small">
			<Icon name="check" size={14} /> Conectado: token creado el {stamp(data.mcp.since)}{#if data.mcp.lastUsed}, usado por última vez el {stamp(data.mcp.lastUsed)}{:else}, todavía sin usar{/if}.
		</p>
	{/if}
	<div class="mcp-acts">
		<button class="btn btn-dark btn-sm" onclick={mcpGenerate} disabled={mcpBusy}><Icon name="plus" size={14} />{data.mcp.active ? 'Generar otro token' : 'Conectar Claude del Mac'}</button>
		{#if data.mcp.active}<button class="btn btn-ghost btn-sm" onclick={mcpRevoke}>Desconectar</button>{/if}
	</div>
</section>

<style>
	.conf {
		white-space: pre;
		overflow-x: auto;
		font-size: 12px;
		padding: 10px 12px;
		border-radius: 10px;
		background: var(--card-2, rgba(127, 127, 127, 0.1));
		margin: 8px 0;
		max-width: 100%;
	}
	.mcp-acts {
		display: flex;
		gap: 8px;
		margin-top: 10px;
		flex-wrap: wrap;
	}
	.note {
		display: flex;
		gap: 12px;
		align-items: flex-start;
	}
	.note p {
		margin: 4px 0 0;
	}
	.note.err {
		color: var(--danger-ink);
	}
	.pending {
		display: flex;
		flex-wrap: wrap;
		gap: 14px;
		align-items: center;
		justify-content: space-between;
	}
	.pending p {
		margin: 4px 0 0;
	}
	.pid {
		word-break: break-all;
		opacity: 0.8;
	}
	.row {
		display: flex;
		gap: 8px;
		flex-wrap: wrap;
	}
	.dev {
		display: flex;
		align-items: center;
		gap: 12px;
		padding: 10px 0;
		border-top: 1px solid var(--line-soft);
	}
	.dev:first-of-type {
		border-top: 0;
	}
	.dot {
		width: 10px;
		height: 10px;
		border-radius: 50%;
		background: var(--line);
		flex-shrink: 0;
	}
	.dot.on {
		background: #2fb36a;
		box-shadow: 0 0 0 4px rgb(47 179 106 / 0.15);
	}
	.info {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 2px;
	}
	.warn {
		color: var(--danger-ink);
	}
	.stats {
		display: flex;
		flex-wrap: wrap;
		gap: 28px;
		margin: 6px 0 10px;
	}
	.stats div {
		display: flex;
		flex-direction: column;
		gap: 2px;
	}
	.lbl {
		font-size: 12px;
		color: var(--muted);
	}
	.conflicts {
		background: var(--chip);
		border-radius: 14px;
		padding: 12px 14px;
		margin-bottom: 10px;
	}
	.conflicts strong {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		color: var(--danger-ink);
	}
	.conflicts p {
		margin: 4px 0;
	}
	.conflicts ul {
		margin: 6px 0 0;
		padding-left: 18px;
		word-break: break-all;
	}
	.steps {
		margin: 8px 0 12px;
		padding-left: 20px;
		display: flex;
		flex-direction: column;
		gap: 10px;
		font-size: 14px;
		line-height: 1.5;
	}
	.myid {
		display: flex;
		align-items: center;
		gap: 8px;
		flex-wrap: wrap;
		margin-top: 6px;
	}
	.myid code {
		background: var(--chip);
		padding: 6px 10px;
		border-radius: 10px;
		font-size: 12.5px;
		word-break: break-all;
	}
	details {
		margin-bottom: 10px;
	}
	summary {
		cursor: pointer;
	}
	.manual {
		display: flex;
		gap: 8px;
		margin-top: 8px;
		flex-wrap: wrap;
	}
	.manual .input {
		flex: 1 1 280px;
		min-width: 0;
		font-size: 13px;
	}
	code {
		font-family: var(--font-mono);
		font-size: 0.92em;
	}
	a {
		color: var(--ink);
	}
</style>
