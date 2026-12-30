<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	// Los otros servidores Linux (VPS y demás) con el agente: cómo está cada uno de un vistazo
	import type { ServerState } from '#lib/server/servers.ts';
	import { bytes, bytesOf, uptime } from '#lib/fmt.ts';

	let { servers, full = false }: { servers: ServerState[]; full?: boolean } = $props();

	const down = $derived(servers.filter((s) => !s.ok));
	const level = (p: number) => (p >= 90 ? 'crit' : p >= 75 ? 'warn' : '');
	const heat = (t: number) => (t >= 85 ? 'crit' : t >= 75 ? 'warn' : '');
	/** El sistema de archivos que importa: la raíz, o el más lleno si alguno aprieta */
	function mainFs(s: ServerState) {
		const fs = s.data?.filesystems ?? [];
		const worst = [...fs].sort((a, b) => b.pct - a.pct)[0];
		const root = fs.find((f) => f.mount === '/') ?? worst;
		return worst && worst.pct >= 85 ? worst : root;
	}
	const pct = (n: number | null) => (n == null ? '—' : String(n).replace('.', ','));
	const rate = (bps: number | null) => (bps == null ? '—' : bps >= 1e6 ? `${(bps / 1e6).toFixed(1).replace('.', ',')} MB/s` : `${Math.round(bps / 1e3)} kB/s`);
	const since = (ms: number) => {
		const m = Math.round((Date.now() - ms) / 60000);
		return m < 60 ? `${Math.max(1, m)} min` : m < 2880 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} d`;
	};
</script>

<section class="card srv" class:full aria-label="Servidores" id={full ? 'servidores' : undefined}>
	<div class="card-head">
		<h2 class="card-title">{#if full}Servidores{:else}<a href="/casa#servidores">Servidores</a>{/if}</h2>
		{#if down.length}
			<span class="badge badge-danger">{down.length} sin respuesta</span>
		{:else}
			<span class="badge ok">{servers.length === 1 ? 'en marcha' : `${servers.length} en marcha`}</span>
		{/if}
	</div>

	<div class="list" class:grid={full}>
		{#each servers as s (s.id)}
			{@const d = s.data}
			{@const fs = mainFs(s)}
			<div class="srv-item" class:off={!s.ok}>
				<div class="nh">
					<span class="name"><span class="dot" class:bad={!s.ok}></span><span translate="no">{s.name}</span></span>
					<span class="meta">
						{#if s.ok && d}encendido {uptime(d.uptime)}{:else}{s.downSince ? `sin respuesta hace ${since(s.downSince)}` : 'sin respuesta'}{/if}
					</span>
				</div>
				{#if !s.ok}
					<p class="err">{s.error ?? 'No responde'}</p>
				{:else if d}
					{#if full}
						<p class="meta" translate="no">{d.os ?? 'Linux'} · {d.kernel} · {d.cores} {d.cores === 1 ? 'núcleo' : 'núcleos'}</p>
					{/if}
					<div class="meter">
						<span class="k">CPU</span>
						<div class="bar"><div class={level(d.cpu_pct ?? 0)} style:width="{d.cpu_pct ?? 0}%"></div></div>
						<span class="v">{pct(d.cpu_pct)}%{#if full}<span class="muted">{` · carga ${d.load[0].toFixed(2).replace('.', ',')}`}</span>{/if}</span>
					</div>
					<div class="meter">
						<span class="k">RAM</span>
						<div class="bar"><div class={level(d.mem.pct)} style:width="{d.mem.pct}%"></div></div>
						<span class="v">{pct(d.mem.pct)}%{#if full}<span class="muted">{` · ${bytesOf(d.mem.used, d.mem.total)}`}</span>{/if}</span>
					</div>
					{#if fs}
						<div class="meter">
							<span class="k" title={fs.mount} translate="no">{fs.mount === '/' ? 'Disco' : fs.mount.split('/').pop()}</span>
							<div class="bar"><div class={level(fs.pct)} style:width="{fs.pct}%"></div></div>
							<span class="v">{pct(fs.pct)}%{#if full}<span class="muted">{` · quedan ${bytes(fs.free)}`}</span>{/if}</span>
						</div>
					{/if}
					{#if full && d.filesystems.length > 1}
						<div class="fss">
							{#each d.filesystems.filter((f) => f !== fs) as f (f.mount)}
								<span class="chip" class:warn={f.pct >= 85} translate="no">{f.mount} {pct(f.pct)}%</span>
							{/each}
						</div>
					{/if}
					<div class="foot">
						{#if d.sensors?.cpu}<span class="t {heat(d.sensors.cpu.temp)}">{Math.round(d.sensors.cpu.temp)} °C</span>{/if}
						{#if full}<span class="muted">↓ {rate(d.net.rx_bps)} · ↑ {rate(d.net.tx_bps)}</span>{/if}
						{#if d.updates}<span class="chip">{d.updates} {d.updates === 1 ? 'actualización' : 'actualizaciones'}</span>{/if}
						{#if d.reboot_required}<span class="chip warn">pide reinicio</span>{/if}
					</div>
				{/if}
			</div>
		{/each}
	</div>
</section>

<style>
	.srv {
		display: flex;
		flex-direction: column;
		gap: 14px;
	}
	.card-title a {
		color: inherit;
		text-decoration: none;
	}
	.badge.ok {
		background: var(--accent);
		color: var(--on-accent);
	}
	.list {
		display: flex;
		flex-direction: column;
		gap: 16px;
	}
	.list.grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
		gap: 12px;
	}
	.list.grid .srv-item {
		background: var(--chip);
		border-radius: 18px;
		padding: 14px;
	}
	.list.grid .bar {
		background: var(--card);
	}
	.srv-item {
		display: flex;
		flex-direction: column;
		gap: 7px;
		min-width: 0;
	}
	.nh {
		display: flex;
		justify-content: space-between;
		align-items: baseline;
		gap: 8px;
	}
	.name {
		font-size: 13px;
		font-weight: 600;
		display: inline-flex;
		align-items: center;
		gap: 7px;
		min-width: 0;
	}
	.dot {
		width: 7px;
		height: 7px;
		border-radius: 99px;
		background: var(--accent);
		flex: none;
	}
	.dot.bad {
		background: var(--danger);
	}
	.meta {
		font-size: 11.5px;
		color: var(--muted);
		margin: 0;
		overflow-wrap: anywhere;
	}
	.err {
		margin: 0;
		font-size: 12.5px;
		background: var(--danger-bg);
		color: var(--danger-ink);
		border-radius: 10px;
		padding: 8px 10px;
	}
	.meter {
		display: grid;
		grid-template-columns: 42px minmax(0, 1fr) auto;
		align-items: center;
		gap: 10px;
	}
	.k {
		font-size: 11px;
		color: var(--muted);
		text-transform: uppercase;
		letter-spacing: 0.04em;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.bar {
		height: 7px;
		background: var(--heat-0);
		border-radius: 99px;
		overflow: hidden;
	}
	.bar div {
		height: 100%;
		border-radius: 99px;
		background: var(--ink);
		transition: width 0.4s ease;
	}
	.bar div.warn {
		background: #f2a33c;
	}
	.bar div.crit {
		background: var(--danger);
	}
	.v {
		font-size: 12px;
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
	}
	.muted {
		color: var(--muted);
	}
	.foot,
	.fss {
		display: flex;
		flex-wrap: wrap;
		gap: 6px 10px;
		align-items: center;
		font-size: 12px;
	}
	.chip {
		background: var(--chip);
		border-radius: 99px;
		padding: 2px 8px;
		font-size: 11.5px;
	}
	.list.grid .chip {
		background: var(--card);
	}
	.chip.warn {
		background: var(--danger-bg);
		color: var(--danger-ink);
	}
	.t {
		font-variant-numeric: tabular-nums;
	}
	.t.warn {
		color: #c27a12;
	}
	.t.crit {
		color: var(--danger);
		font-weight: 600;
	}
</style>
