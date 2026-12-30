<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import Icon from '#lib/components/Icon.svelte';
	import { api } from '#lib/api.ts';
	import { ui } from '#lib/ui.svelte.ts';
	import { uptime } from '#lib/fmt.ts';

	let { data } = $props();
	const stateOf = (id: string) => data.states.find((s) => s.id === id);

	type Form = { id?: string; name: string; url: string; token: string; insecure: boolean };
	const blank = (): Form => ({ name: '', url: '', token: '', insecure: false });
	let form = $state<Form | null>(null);
	let busy = $state(false);
	let tested = $state<string | null>(null);

	function edit(s: (typeof data.servers)[number]) {
		form = { id: s.id, name: s.name, url: s.url, token: '', insecure: s.insecure ?? false };
		tested = null;
	}
	async function test() {
		if (!form) return;
		busy = true;
		tested = null;
		try {
			const r = await api<{ host: string; os: string | null }>('/api/servers', { body: { ...form, test: true } });
			tested = `Responde: ${r.host}${r.os ? ` · ${r.os}` : ''}`;
		} catch (e) {
			ui.error(e);
		} finally {
			busy = false;
		}
	}
	async function save() {
		if (!form) return;
		busy = true;
		try {
			await api('/api/servers', { body: form });
			ui.toast(form.id ? 'Guardado' : 'Servidor añadido');
			form = null;
			await invalidateAll();
		} catch (e) {
			ui.error(e);
		} finally {
			busy = false;
		}
	}
	async function remove(id: string, name: string) {
		if (!confirm(`¿Quitar «${name}» del dashboard? El agente sigue instalado en el servidor.`)) return;
		try {
			await api(`/api/servers?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
			if (form?.id === id) form = null;
			await invalidateAll();
		} catch (e) {
			ui.error(e);
		}
	}

	// ---- Instalación: un token nuevo y los comandos ya rellenos ----
	let token = $state('');
	// Tailscale (recomendado): sin puertos abiertos ni HTTPS propio. Internet: IP de casa y HTTPS.
	let mode = $state<'tailscale' | 'internet'>('tailscale');
	let peerIp = $state('');
	const tls = $derived(mode === 'internet');
	function newToken() {
		const b = new Uint8Array(32);
		crypto.getRandomValues(b);
		token = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
	}
	const ip = $derived(peerIp.trim() || (mode === 'tailscale' ? 'IP_TAILSCALE_DEL_DASHBOARD' : 'IP_PUBLICA_DE_CASA'));
	const vps = $derived(mode === 'tailscale' ? 'IP_TAILSCALE_DEL_VPS' : 'IP_DEL_VPS');
	const tk = $derived(token || 'EL_TOKEN');
	const config = $derived(
		JSON.stringify({ token: tk, bind: '0.0.0.0', port: 8791, allow: [ip], ...(tls ? { tls_cert: '/etc/disk-agent/cert.pem', tls_key: '/etc/disk-agent/key.pem' } : {}) }, null, 2)
	);
	const install = $derived(
		[
			...(mode === 'tailscale'
				? [
						'# 0) En el VPS, como root: Tailscale (te da un enlace para meterlo en tu tailnet)',
						'curl -fsSL https://tailscale.com/install.sh | sh && tailscale up',
						'tailscale ip -4      # → IP_TAILSCALE_DEL_VPS',
						''
					]
				: []),
			'# 1) Desde el servidor del dashboard: copia el agente al VPS',
			`scp ~/dash/disk-agent/disk-agent.py ~/dash/disk-agent/disk-agent.service root@${mode === 'tailscale' ? 'IP_PUBLICA_DEL_VPS' : vps}:/tmp/`,
			'',
			'# 2) En el VPS, como root',
			'mkdir -p /opt/disk-agent /etc/disk-agent',
			'mv /tmp/disk-agent.py /opt/disk-agent/ && mv /tmp/disk-agent.service /etc/systemd/system/',
			`cat > /etc/disk-agent/config.json <<'EOF'\n${config}\nEOF`,
			'chmod 600 /etc/disk-agent/config.json',
			...(tls
				? [
						'openssl req -x509 -newkey rsa:2048 -nodes -days 3650 -subj "/CN=disk-agent" \\',
						'  -keyout /etc/disk-agent/key.pem -out /etc/disk-agent/cert.pem && chmod 600 /etc/disk-agent/key.pem'
					]
				: []),
			'apt install -y smartmontools 2>/dev/null || dnf install -y smartmontools   # opcional: temperatura de discos',
			'systemctl daemon-reload && systemctl enable --now disk-agent',
			'',
			...(mode === 'tailscale'
				? [
						'# 3) Nada que abrir: el puerto 8791 NO se abre en el cortafuegos de tu proveedor. Si usas ufw:',
						'ufw allow in on tailscale0 to any port 8791 proto tcp'
					]
				: ['# 3) Abre el puerto 8791 solo a tu IP de casa (además del cortafuegos del panel de tu proveedor)', `ufw allow from ${ip} to any port 8791 proto tcp`]),
			'',
			'# 4) Prueba en el propio VPS',
			`curl -s${tls ? 'k' : ''} -H "Authorization: Bearer ${tk}" ${tls ? 'https' : 'http'}://localhost:8791/system | head -c 300`
		].join('\n')
	);
	let copied = $state(false);
	async function copyInstall() {
		try {
			await navigator.clipboard.writeText(install);
			copied = true;
			setTimeout(() => (copied = false), 2000);
		} catch {
			ui.error('No he podido copiarlo: selecciónalo y cópialo a mano');
		}
	}
	function useForNew() {
		form = { ...blank(), token, insecure: tls, url: `${tls ? 'https' : 'http'}://${vps}:8791` };
		tested = null;
	}
</script>

<svelte:head><title>Servidores · Ajustes</title></svelte:head>

<div class="page-head">
	<div>
		<h1>Servidores</h1>
		<p>
			Otros servidores Linux (un VPS, otra máquina…) que quieres ver junto al Proxmox: si responden, CPU, memoria, carga, discos, red, temperatura, actualizaciones pendientes y si piden reinicio. Salen en Casa y en Hoy, Claude
			los conoce y te avisa por Telegram si uno deja de responder 5 minutos o se le llena un disco.
		</p>
	</div>
</div>

<section class="card">
	<div class="card-head">
		<h2 class="card-title">Tus servidores</h2>
		{#if !form}<button class="btn btn-dark btn-sm" onclick={() => ((form = blank()), (tested = null))}><Icon name="plus" size={15} />Añadir</button>{/if}
	</div>
	{#if data.proxmox}
		{@const px = data.proxmox}
		{@const st = px.state}
		<div class="srow">
			<span class="dot" class:on={st?.ok || (!px.agent && px.api)} class:bad={st && !st.ok}></span>
			<div class="info">
				<strong>Proxmox <span class="tag">homelab</span></strong>
				<span class="small muted mono" translate="no">{px.agent ? px.agentUrl : px.apiUrl}</span>
				{#if st?.ok && st.data}
					<span class="small muted">{st.data.os ?? 'Linux'} · encendido {uptime(st.data.uptime)} · CPU {String(st.data.cpu_pct ?? '—').replace('.', ',')}% · RAM {String(st.data.mem.pct).replace('.', ',')}%{st.data.updates ? ` · ${st.data.updates} actualizaciones` : ''}{st.data.reboot_required ? ' · pide reinicio' : ''}</span>
				{:else if st}
					<span class="small err">Agente: {st.error ?? 'No responde'}</span>
				{:else}
					<span class="small muted">Sin agente: solo la API de Proxmox. Instálalo para ver uptime, temperaturas y discos.</span>
				{/if}
				<span class="small muted">Se configura en el <code>.env</code> ({[px.api ? 'PROXMOX_*' : '', px.agent ? 'DISKS_URL/DISKS_TOKEN' : ''].filter(Boolean).join(', ')}); sale en la tarjeta del homelab.</span>
			</div>
		</div>
	{/if}
	{#if !data.servers.length && !form}
		<p class="small muted">{data.proxmox ? 'Ningún servidor más.' : 'Todavía ninguno.'} Instala el agente en el servidor (abajo) y añádelo aquí.</p>
	{/if}
	{#each data.servers as s (s.id)}
		{@const st = stateOf(s.id)}
		<div class="srow">
			<span class="dot" class:on={st?.ok} class:bad={st && !st.ok}></span>
			<div class="info">
				<strong translate="no">{s.name}</strong>
				<span class="small muted mono" translate="no">{s.url}{s.insecure ? ' · certificado propio' : ''}</span>
				{#if st?.ok && st.data}
					<span class="small muted">{st.data.os ?? 'Linux'} · encendido {uptime(st.data.uptime)} · CPU {String(st.data.cpu_pct ?? '—').replace('.', ',')}% · RAM {String(st.data.mem.pct).replace('.', ',')}%</span>
				{:else if st}
					<span class="small err">{st.error ?? 'No responde'}</span>
				{/if}
			</div>
			<div class="row">
				<button class="btn btn-soft btn-sm" onclick={() => edit(s)}>Editar</button>
				<button class="btn btn-soft btn-sm" onclick={() => remove(s.id, s.name)} aria-label="Quitar {s.name}"><Icon name="trash" size={15} /></button>
			</div>
		</div>
	{/each}

	{#if form}
		<div class="form">
			<div class="grid2">
				<div class="field">
					<label for="srv-name">Nombre</label>
					<input id="srv-name" class="input" bind:value={form.name} placeholder="VPS" maxlength="40" />
				</div>
				<div class="field">
					<label for="srv-url">Dirección del agente</label>
					<input id="srv-url" class="input mono" bind:value={form.url} placeholder="https://1.2.3.4:8791" autocomplete="off" spellcheck="false" />
				</div>
			</div>
			<div class="field">
				<label for="srv-token">Token del agente</label>
				<input id="srv-token" class="input mono" type="password" bind:value={form.token} placeholder={form.id ? 'Déjalo vacío para no cambiarlo' : 'El de /etc/disk-agent/config.json'} autocomplete="off" />
			</div>
			<label class="opt"><input type="checkbox" class="check" bind:checked={form.insecure} /> Certificado autofirmado (HTTPS del propio agente)</label>
			{#if tested}<p class="small okmsg"><Icon name="check" size={14} />{tested}</p>{/if}
			<div class="row-end gap">
				<button class="btn btn-soft" onclick={() => (form = null)}>Cancelar</button>
				<button class="btn btn-soft" onclick={test} disabled={busy || !form.url}>Probar</button>
				<button class="btn btn-dark" onclick={save} disabled={busy || !form.name || !form.url}>{form.id ? 'Guardar' : 'Añadir'}</button>
			</div>
		</div>
	{/if}
</section>

<section class="card">
	<h2 class="card-title">Instalar el agente en un servidor</h2>
	<p class="small muted">
		Es el mismo <code>disk-agent.py</code> del Proxmox: Python sin dependencias, como servicio de systemd y como root (para leer temperaturas y SMART). Vale para Debian, Ubuntu, Rocky, Alma… Elige cómo llega el dashboard, genera
		un token y copia los comandos.
	</p>
	<div class="seg" role="group" aria-label="Cómo llega el dashboard">
		<button class="pill" aria-pressed={mode === 'tailscale'} onclick={() => (mode = 'tailscale')}>Por Tailscale (recomendado)</button>
		<button class="pill" aria-pressed={mode === 'internet'} onclick={() => (mode = 'internet')}>Por internet con HTTPS</button>
	</div>
	<p class="small muted">
		{#if mode === 'tailscale'}
			Sin abrir puertos ni certificados. La IP del dashboard es la de Tailscale de la máquina donde corre (<code>tailscale ip -4</code> allí); en la dirección del servidor pondrás la de Tailscale del VPS.
		{:else}
			El puerto queda abierto a internet, solo para tu IP de casa (<code>curl -s ifconfig.me</code> en el servidor del dashboard). Si esa IP cambia, el agente dejará de contestar hasta que la actualices.
		{/if}
	</p>
	<div class="grid2">
		<div class="field">
			<span class="label">Token</span>
			<div class="row">
				<input class="input mono grow" value={token} readonly placeholder="Sin generar" aria-label="Token" />
				<button class="btn btn-soft" onclick={newToken}>Generar</button>
			</div>
		</div>
		<div class="field">
			<label for="peer-ip">{mode === 'tailscale' ? 'IP de Tailscale del dashboard' : 'IP pública de casa'}</label>
			<input id="peer-ip" class="input mono" bind:value={peerIp} placeholder={mode === 'tailscale' ? '100.x.y.z' : '88.12.34.56'} spellcheck="false" />
		</div>
	</div>
	<pre class="conf mono">{install}</pre>
	<div class="row">
		<button class="btn btn-soft" onclick={copyInstall}><Icon name={copied ? 'check' : 'copy'} size={15} />{copied ? 'Copiado' : 'Copiar comandos'}</button>
		{#if token}<button class="btn btn-dark" onclick={useForNew}>Añadirlo con este token</button>{/if}
	</div>
	<p class="small muted tip">
		Para actualizar el agente: copia el <code>disk-agent.py</code> nuevo a <code>/opt/disk-agent/</code> y <code>systemctl restart disk-agent</code>.
	</p>
</section>

<style>
	.srow {
		display: flex;
		align-items: center;
		gap: 12px;
		padding: 10px 0;
		border-top: 1px solid var(--line-soft);
	}
	@media (max-width: 560px) {
		.srow {
			flex-wrap: wrap;
		}
		.srow .info {
			flex-basis: calc(100% - 22px);
		}
		.srow > .row {
			margin-left: 22px;
		}
	}
	.srow:first-of-type {
		border-top: 0;
	}
	.info {
		display: flex;
		flex-direction: column;
		gap: 2px;
		min-width: 0;
		flex: 1;
	}
	.info span {
		overflow-wrap: anywhere;
	}
	.dot {
		width: 10px;
		height: 10px;
		border-radius: 50%;
		background: var(--line);
		flex: none;
	}
	.dot.on {
		background: var(--accent);
	}
	.dot.bad {
		background: var(--danger);
	}
	.err {
		color: var(--danger-ink);
	}
	.row {
		display: flex;
		gap: 8px;
		flex-wrap: wrap;
		align-items: center;
	}
	.grow {
		flex: 1;
		min-width: 0;
	}
	.form {
		display: flex;
		flex-direction: column;
		gap: 12px;
		margin-top: 12px;
		padding-top: 14px;
		border-top: 1px solid var(--line-soft);
	}
	.grid2 {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
		gap: 12px;
		margin: 10px 0;
	}
	.opt {
		display: flex;
		align-items: center;
		gap: 8px;
		font-size: 13px;
	}
	.okmsg {
		display: flex;
		align-items: center;
		gap: 6px;
		margin: 0;
	}
	.conf {
		white-space: pre;
		overflow-x: auto;
		font-size: 12px;
		padding: 10px 12px;
		border-radius: 10px;
		background: var(--card-2, rgba(127, 127, 127, 0.1));
		margin: 12px 0;
		max-width: 100%;
	}
.tag {
		font-size: 11px;
		font-weight: 500;
		color: var(--muted);
		background: var(--chip);
		border-radius: 99px;
		padding: 1px 7px;
		margin-left: 4px;
	}
	.seg {
		display: flex;
		gap: 6px;
		flex-wrap: wrap;
		margin: 10px 0 6px;
	}
	.tip {
		margin-top: 12px;
	}
</style>
