<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	import Icon from '../Icon.svelte';
	import WidgetNote from '../WidgetNote.svelte';
	import DisksPanel from './DisksPanel.svelte';
	import type { Homelab, PveGuest } from '#lib/server/integrations/proxmox.ts';
	import type { Widget } from '#lib/server/cache.ts';
	import { bytesOf, uptime } from '#lib/fmt.ts';
	import { ui } from '#lib/ui.svelte.ts';

	async function copy(ip: string) {
		try {
			await navigator.clipboard.writeText(ip);
			ui.toast(`${ip} copiada`);
		} catch {
			ui.toast(ip);
		}
	}

	let { lab, full = false }: { lab: Widget<Homelab>; full?: boolean } = $props();

	let filter = $state<'running' | 'stopped' | 'all'>('running');
	let q = $state('');

	const d = $derived(lab.status === 'ok' ? lab.data : null);
	const top = $derived(d ? d.guests.list.filter((g) => g.status === 'running').slice(0, 3) : []);
	const fullStorage = $derived(d ? d.storage.filter((s) => s.pct >= 85) : []);
	// Temperatura de la CPU (con disk-agent en el servidor): verde, ojo a 75 °C, mal a 85 °C (o cerca del límite)
	const cpuTemp = $derived(d?.sensors?.cpu ?? null);
	const temps = $derived(d?.temps ?? []);
	const heatOf = (l: string) => (l === 'crit' || l === 'hot' ? 'hot' : l === 'warm' ? 'warm' : '');
	const heat = $derived(heatOf(temps.find((t) => t.id === 'cpu')?.level ?? ''));
	const hotOnes = $derived(temps.filter((t) => t.level === 'hot' || t.level === 'crit'));
	const drives = $derived(d?.sensors?.drives ?? []);
	const tempOf = (id: string) => temps.find((t) => t.id === id);
	const sizeOf = (b: number) => (b >= 1e12 ? `${(b / 1e12).toFixed(b >= 1e13 ? 0 : 1).replace('.', ',')} TB` : `${Math.round(b / 1e9)} GB`);
	const hours = (min: number) => (min >= 120 ? `${Math.round(min / 60)} h` : `${min} min`);
	/** Lo que preocupa de la salud de un disco, en una línea */
	function healthNote(x: (typeof drives)[number]): { bits: string[]; bad: boolean } | null {
		const h = x.health;
		if (!h) return null;
		const bits: string[] = [];
		let bad = h.passed === false || !!h.critical_warning || !!h.media_errors || !!h.reallocated || !!h.pending;
		if (h.passed === false) bits.push('SMART: fallo');
		if (h.critical_warning) bits.push(`aviso crítico ${h.critical_warning}`);
		if (h.percentage_used != null) {
			bits.push(`desgaste ${h.percentage_used}%`);
			if (h.percentage_used >= 80) bad = true;
		}
		if (h.media_errors) bits.push(`${h.media_errors} errores de medio`);
		if (h.reallocated) bits.push(`${h.reallocated} sectores reasignados`);
		if (h.pending) bits.push(`${h.pending} pendientes`);
		if (h.warning_temp_min) bits.push(`${hours(h.warning_temp_min)} sobre el aviso`);
		if (h.critical_temp_min) bits.push(`${hours(h.critical_temp_min)} sobre el crítico`);
		return bits.length ? { bits, bad } : null;
	}
	const guests = $derived.by(() => {
		if (!d) return [] as PveGuest[];
		const term = q.trim().toLowerCase();
		return d.guests.list.filter(
			(g) =>
				(filter === 'all' || (filter === 'running' ? g.status === 'running' : g.status !== 'running')) &&
				(!term || g.name.toLowerCase().includes(term) || String(g.vmid).includes(term) || g.tags.some((t) => t.includes(term)) || g.ips.some((i) => i.ip.includes(term)))
		);
	});
	const level = (p: number) => (p >= 90 ? 'crit' : p >= 75 ? 'warn' : '');
</script>

<section class="card lab" class:full aria-label="Homelab" id={full ? 'homelab' : undefined}>
	<div class="card-head">
		<h2 class="card-title">{#if full}Homelab{:else}<a href="/casa#homelab">Homelab</a>{/if}</h2>
		{#if d}
			{#if d.guests.down.length}
				<span class="badge badge-danger">{d.guests.down.length} {d.guests.down.length === 1 ? 'caída' : 'caídas'}</span>
			{:else}
				<span class="badge ok">{d.guests.running} encendidas</span>
			{/if}
		{/if}
	</div>

	{#if lab.status === 'off'}
		<WidgetNote status="off" text={lab.hint} />
	{:else if lab.status === 'error'}
		<WidgetNote status="error" text={lab.message} />
	{:else if d}
		<div class="sum">
			<div><span class="serif big">{d.totals.cpu}<small>%</small></span><span class="lbl">CPU</span></div>
			<div><span class="serif big">{Math.round((d.totals.mem / Math.max(1, d.totals.maxmem)) * 100)}<small>%</small></span><span class="lbl">RAM · {bytesOf(d.totals.mem, d.totals.maxmem)}</span></div>
			<div><span class="serif big">{d.guests.running}<small>/{d.guests.total}</small></span><span class="lbl">VMs y LXC</span></div>
			{#if cpuTemp}
				<div title={temps.length > 1 ? temps.map((x) => `${x.name}: ${Math.round(x.temp)} °C`).join(' · ') : undefined}>
					<span class="serif big {heat}">{Math.round(cpuTemp.temp)}<small>°C</small></span><span class="lbl">Temperatura CPU</span>
				</div>
			{/if}
		</div>

		{#each hotOnes as t (t.id)}
			<div class="alert">
				<span class="dot" style="background: var(--danger)"></span>
				<span><strong>{t.name}</strong> está a <strong>{Math.round(t.temp)} °C</strong> (aviso a {t.hot} °C): mira la ventilación o qué lo está cargando.</span>
			</div>
		{/each}

		{#if full && (drives.length || temps.length)}
			<div class="temps">
				<div class="thead"><h3 class="sub">Temperaturas y salud</h3>{#if drives.length}<a class="btn btn-soft btn-sm" href="/casa/discos">Ver histórico</a>{/if}</div>
				{#if cpuTemp}
					{@const t = tempOf('cpu')}
					<div class="trow">
						<span class="tname">CPU <span class="muted" translate="no">{cpuTemp.chip}</span></span>
						<span class="tmeta muted">{cpuTemp.cores?.length ? cpuTemp.cores.map((c) => `${c.label} ${Math.round(c.temp)}°`).slice(0, 8).join(' · ') : ''}</span>
						<span class="tval {heatOf(t?.level ?? '')}">{Math.round(cpuTemp.temp)} °C</span>
					</div>
				{/if}
				{#each drives as x (x.name)}
					{@const t = tempOf(`disk:${x.name}`)}
					{@const hn = healthNote(x)}
					{@const bits = [x.kind === 'nvme' ? 'NVMe' : x.kind === 'hdd' ? 'HDD' : 'SSD', ...(x.size ? [sizeOf(x.size)] : []), ...(x.sensors.length > 1 ? x.sensors.map((s) => `${s.label} ${Math.round(s.temp)}°`) : []), ...(hn?.bits ?? [])]}
					<div class="trow">
						<span class="tname"><a class="mono" href="/casa/discos?disco={x.name}" translate="no">{x.name}</a> <span class="muted" translate="no">{x.model ?? ''}</span></span>
						<span class="tmeta" class:bad={hn?.bad}>{#each bits as b, i}{#if i}<span aria-hidden="true">{' · '}</span>{/if}<span>{b}</span>{/each}</span>
						<span class="tval {heatOf(t?.level ?? '')}">{x.standby ? 'en reposo' : x.temp != null ? `${Math.round(x.temp)} °C` : '—'}</span>
					</div>
				{/each}
				{#each d.sensors?.other ?? [] as o}
					<div class="trow">
						<span class="tname muted" translate="no">{o.chip}</span>
						<span class="tmeta muted" translate="no">{o.label}</span>
						<span class="tval">{Math.round(o.temp)} °C</span>
					</div>
				{/each}
			</div>
		{/if}

		{#each d.ipConflicts as c}
			<div class="alert">
				<span class="dot" style="background: var(--danger)"></span>
				<span>La IP <strong class="mono">{c.ip}</strong> la tienen a la vez {c.guests.join(' y ')}</span>
			</div>
		{/each}
		{#each d.guests.down as g}
			<div class="alert">
				<span class="dot" style="background: var(--danger)"></span>
				<span><strong translate="no">{g.name}</strong> está apagada en {g.node}</span>
			</div>
		{/each}

		<!-- En Hoy, con un solo nodo, sus barras repiten lo de arriba: fuera -->
		{#if full || d.nodes.length > 1 || d.nodes.some((n) => !n.online)}
		<div class="nodes" class:grid={full}>
			{#each d.nodes as n (n.name)}
				<div class="node" class:offline={!n.online}>
					<div class="nh">
						<span class="mono name" translate="no">{n.name}</span>
						<span class="meta">{n.online ? `${n.cores} núcleos${n.temp != null ? ` · ${n.temp} °C` : ''} · arriba ${uptime(n.uptime)}` : 'sin conexión'}</span>
					</div>
					{#if n.online}
						<div class="meter">
							<span class="k">CPU</span>
							<div class="bar"><div class={level(n.cpu)} style="width: {n.cpu}%"></div></div>
							<span class="v">{n.cpu}%</span>
						</div>
						<div class="meter">
							<span class="k">RAM</span>
							<div class="bar"><div class={level(n.memPct)} style="width: {n.memPct}%"></div></div>
							<span class="v">{bytesOf(n.mem, n.maxmem)}</span>
						</div>
						{#if full && n.maxdisk}
							{@const dp = Math.round((n.disk / n.maxdisk) * 100)}
							<div class="meter">
								<span class="k">Disco</span>
								<div class="bar"><div class={level(dp)} style="width: {dp}%"></div></div>
								<span class="v">{bytesOf(n.disk, n.maxdisk)}</span>
							</div>
						{/if}
					{/if}
				</div>
			{/each}
		</div>
		{/if}

		{#if !full}
			{#each fullStorage as s}
				<div class="alert warn"><Icon name="warning" size={15} /><span><strong translate="no">{s.name}</strong> al {s.pct}% en {s.node}</span></div>
			{/each}
			{#if d.disks?.length || d.disksError}
				<DisksPanel disks={d.disks ?? []} error={d.disksError} />
			{/if}
			{#if top.length}
				<div class="top">
					<span class="lbl">Lo que más consume</span>
					{#each top as g (g.id)}
						<div class="g">
							<span class="gname" translate="no">{g.name}</span>
							<span class="gv">{g.cpu}% · {bytesOf(g.mem, g.maxmem)}</span>
						</div>
					{/each}
				</div>
			{/if}
		{:else}
			{#if d.storage.length}
				<h3 class="sub">Almacenamiento</h3>
				<div class="stor">
					{#each d.storage as s (s.node + s.name)}
						<div class="meter">
							<span class="k wide"><span class="mono" translate="no">{s.name}</span><span class="meta">{s.node}</span></span>
							<div class="bar"><div class={level(s.pct)} style="width: {s.pct}%"></div></div>
							<span class="v">{bytesOf(s.used, s.total)}</span>
						</div>
					{/each}
				</div>
			{/if}

			{#if d.disks?.length || d.disksError}
				<DisksPanel disks={d.disks ?? []} error={d.disksError} full />
			{/if}

			<div class="gh">
				<h3 class="sub">Máquinas</h3>
				<div class="seg" role="group" aria-label="Filtrar">
					<button aria-pressed={filter === 'running'} onclick={() => (filter = 'running')}>Encendidas · {d.guests.running}</button>
					<button aria-pressed={filter === 'stopped'} onclick={() => (filter = 'stopped')}>Apagadas · {d.guests.total - d.guests.running}</button>
					<button aria-pressed={filter === 'all'} onclick={() => (filter = 'all')}>Todas</button>
				</div>
				<input class="input search" bind:value={q} placeholder="Buscar por nombre, id, IP o etiqueta" aria-label="Buscar máquina" />
			</div>
			<div class="table">
				{#if guests.length && filter !== 'stopped'}
					<div class="row head" aria-hidden="true"><span></span><span>Nombre</span><span>CPU</span><span>RAM</span><span class="up">Arriba</span></div>
				{/if}
				{#each guests as g (g.id)}
					<div class="row" class:off={g.status !== 'running'}>
						<span class="st {g.status}" title={g.status}></span>
						<span class="gname">
							{g.name}
							<span class="meta mono">{g.type === 'lxc' ? 'CT' : 'VM'} {g.vmid} · {g.node}{#if g.important} · <span title={d.watchMode === 'tag' ? 'Etiqueta watch' : 'Arranca con el nodo'}>vigilada</span>{/if}</span>
							{#if g.ips.length}
								<span class="ips">
									{#each g.ips as ip (ip.ip)}
										<button class="ip mono" class:ts={ip.kind === 'tailscale'} class:dup={d.ipConflicts.some((c) => c.ip === ip.ip)} onclick={() => copy(ip.ip)} title="Copiar">
											{ip.ip}{#if ip.kind === 'tailscale'}<span class="k">tailscale</span>{/if}
										</button>
									{/each}
								</span>
							{/if}
						</span>
						{#if g.status === 'running'}
							<span class="cell">
								<span class="ck">CPU</span>
								<span class="mini"><span class={level(g.cpu)} style="width: {g.cpu}%"></span></span>
								<span>{g.cpu}%</span>
							</span>
							<span class="cell">
								<span class="ck">RAM</span>
								<span class="mini"><span class={level(Math.round((g.mem / Math.max(1, g.maxmem)) * 100))} style="width: {Math.round((g.mem / Math.max(1, g.maxmem)) * 100)}%"></span></span>
								<span>{bytesOf(g.mem, g.maxmem)}</span>
							</span>
							<span class="mono up">{uptime(g.uptime)}</span>
						{:else}
							<span class="cell stopped">{g.status === 'unknown' ? 'nodo sin conexión' : g.status === 'paused' ? 'en pausa' : 'apagada'}</span>
						{/if}
					</div>
				{:else}
					<p class="empty muted small">Nada por aquí.</p>
				{/each}
			</div>
			<p class="foot tiny muted">
				{d.watchMode === 'tag'
					? 'Avisa solo de las máquinas con la etiqueta «watch».'
					: 'Avisa de las máquinas con «Iniciar al arrancar» que estén apagadas. Ponle la etiqueta «watch» a las que quieras vigilar para elegirlas tú.'}
			</p>
		{/if}
	{/if}
</section>

<style>
	.ips {
		display: flex;
		flex-wrap: wrap;
		gap: 4px;
		margin-top: 4px;
	}
	.ip {
		border: 0;
		background: var(--chip);
		color: var(--ink);
		font-size: 11.5px;
		padding: 2px 7px;
		border-radius: 6px;
		cursor: pointer;
		display: inline-flex;
		gap: 5px;
		align-items: center;
	}
	.ip:hover {
		background: var(--line);
	}
	.ip .k {
		color: var(--muted);
		font-size: 10px;
	}
	.ip.dup {
		background: var(--danger-bg);
		color: var(--danger-ink);
	}
	.lab {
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
	.sum {
		display: flex;
		gap: 22px;
		flex-wrap: wrap;
	}
	.sum div {
		display: flex;
		flex-direction: column;
	}
	.big {
		font-size: 34px;
		line-height: 1;
	}
	.big small {
		font-size: 18px;
		color: var(--muted);
	}
	.lbl {
		font-size: 12px;
		color: var(--muted);
		margin-top: 2px;
	}
	.alert {
		display: flex;
		align-items: center;
		gap: 8px;
		font-size: 13px;
		background: var(--danger-bg);
		color: var(--danger-ink);
		border-radius: 12px;
		padding: 10px 12px;
	}
	.alert.warn {
		background: var(--chip);
		color: var(--ink);
	}
	.nodes {
		display: flex;
		flex-direction: column;
		gap: 14px;
	}
	.nodes.grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
		gap: 12px;
	}
	.nodes.grid .node {
		background: var(--chip);
		border-radius: 18px;
		padding: 14px;
	}
	.node {
		display: flex;
		flex-direction: column;
		gap: 7px;
	}
	.node.offline {
		opacity: 0.55;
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
	}
	.meta {
		font-size: 11.5px;
		color: var(--muted);
		font-weight: 400;
	}
	.meter {
		display: grid;
		grid-template-columns: 34px minmax(0, 1fr) auto;
		align-items: center;
		gap: 10px;
	}
	.k {
		font-size: 11px;
		color: var(--muted);
		text-transform: uppercase;
		letter-spacing: 0.04em;
	}
	.k.wide {
		display: flex;
		flex-direction: column;
		text-transform: none;
		letter-spacing: 0;
		font-size: 13px;
		color: var(--ink);
		min-width: 0;
	}
	.bar {
		height: 7px;
		background: var(--heat-0);
		border-radius: 99px;
		overflow: hidden;
	}
	.nodes.grid .bar {
		background: var(--card);
	}
	.bar div,
	.mini span {
		display: block;
		height: 100%;
		border-radius: 99px;
		background: var(--ink);
		transition: width 0.4s ease;
	}
	.bar div.warn,
	.mini span.warn {
		background: #f2a33c;
	}
	.bar div.crit,
	.mini span.crit {
		background: var(--danger);
	}
	.v,
	.gv,
	.cell {
		font-variant-numeric: tabular-nums;
	}
	.v {
		font-size: 12px;
		color: var(--muted);
		text-align: right;
		white-space: nowrap;
	}
	.top {
		display: flex;
		flex-direction: column;
		gap: 6px;
		padding-top: 12px;
		border-top: 1px solid var(--line-soft);
	}
	.g {
		display: flex;
		justify-content: space-between;
		gap: 10px;
		font-size: 13px;
	}
	.gname {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.gv {
		font-size: 12px;
		color: var(--muted);
		white-space: nowrap;
	}
	.sub {
		margin: 8px 0 0;
		font-size: 14px;
	}
	.stor {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
		gap: 10px 24px;
	}
	.stor .meter {
		grid-template-columns: 120px minmax(0, 1fr) auto;
	}
	.gh {
		display: flex;
		align-items: center;
		gap: 12px;
		flex-wrap: wrap;
	}
	.gh .sub {
		margin: 8px 8px 0 0;
		align-self: center;
	}
	.search {
		flex: 1 1 200px;
		height: 38px;
	}
	.table {
		display: flex;
		flex-direction: column;
	}
	.row {
		display: grid;
		grid-template-columns: 10px minmax(0, 1.6fr) minmax(0, 1fr) minmax(0, 1.3fr) 44px;
		align-items: center;
		gap: 14px;
		padding: 10px 4px;
		border-bottom: 1px solid var(--line-soft);
		font-size: 13px;
	}
	.row.head {
		padding-top: 2px;
		padding-bottom: 8px;
		font-size: 11px;
		text-transform: uppercase;
		letter-spacing: 0.04em;
		color: var(--muted-2);
	}
	.row .gname {
		display: flex;
		flex-direction: column;
		font-weight: 500;
	}
	.row.off .gname {
		color: var(--muted);
	}
	.st {
		width: 8px;
		height: 8px;
		border-radius: 9px;
		background: var(--muted-2);
	}
	.st.running {
		background: var(--ok);
	}
	.st.paused {
		background: #f2a33c;
	}
	.cell {
		display: flex;
		align-items: center;
		gap: 8px;
		min-width: 0;
		font-size: 12px;
		color: var(--muted);
		white-space: nowrap;
	}
	.cell.stopped {
		grid-column: 3 / -1;
	}
	.ck {
		display: none;
		width: 30px;
		font-size: 10.5px;
		letter-spacing: 0.04em;
		color: var(--muted-2);
	}
	.mini {
		flex: 1;
		min-width: 30px;
		height: 5px;
		background: var(--heat-0);
		border-radius: 99px;
		overflow: hidden;
	}
	.up {
		font-size: 12px;
		color: var(--muted);
		text-align: right;
	}
	.empty {
		padding: 12px 4px;
		margin: 0;
	}
	.foot {
		margin: 0;
	}
	@media (max-width: 700px) {
		.row {
			grid-template-columns: 10px minmax(0, 1fr) auto;
			row-gap: 6px;
		}
		.row .cell {
			grid-column: 2 / -1;
		}
		.ck {
			display: inline;
		}
		.row .cell.stopped {
			grid-column: 3;
		}
		.up,
		.row.head {
			display: none;
		}
		.stor .meter {
			grid-template-columns: 96px minmax(0, 1fr) auto;
		}
	}
	.big.warm {
		color: #c98a00;
	}
	.big.hot {
		color: var(--danger-ink);
	}
	.temps {
		margin-top: 14px;
		display: grid;
		gap: 2px;
	}
	.thead {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		margin-bottom: 6px;
	}
	.tname a {
		color: inherit;
		text-underline-offset: 3px;
	}
	.temps .sub {
		font-size: 0.78rem;
		text-transform: uppercase;
		letter-spacing: 0.06em;
		color: var(--muted);
		margin: 0 0 6px;
		font-weight: 600;
	}
	.trow {
		display: grid;
		grid-template-columns: minmax(0, 300px) minmax(0, 1fr) 90px;
		gap: 12px;
		align-items: baseline;
		padding: 6px 0;
		border-top: 1px solid var(--line);
		font-size: 0.86rem;
	}
	.tname {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.tmeta {
		font-size: 0.78rem;
		color: var(--muted);
	}
	.tmeta.bad {
		color: var(--danger-ink);
	}
	.tval {
		text-align: right;
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
	}
	.tval.warm {
		color: #c98a00;
	}
	.tval.hot {
		color: var(--danger-ink);
		font-weight: 600;
	}
	@media (max-width: 640px) {
		.trow {
			grid-template-columns: minmax(0, 1fr) auto;
		}
		.trow .tmeta {
			grid-column: 1 / -1;
			grid-row: 2;
		}
	}
</style>
