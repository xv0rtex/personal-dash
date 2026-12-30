<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	import Icon from '../Icon.svelte';
	import { api } from '#lib/api.ts';
	import { ui } from '#lib/ui.svelte.ts';
	import { invalidateAll } from '$app/navigation';
	import { bytesOf } from '#lib/fmt.ts';
	import type { ExtDisk } from '#lib/server/integrations/disks.ts';

	/** Discos externos del servidor, con su botón de apagar y encender. */
	let { disks, error = null, full = false }: { disks: ExtDisk[]; error?: string | null; full?: boolean } = $props();

	let busy = $state<string | null>(null);
	let asking = $state<string | null>(null);

	async function power(d: ExtDisk, on: boolean) {
		asking = null;
		busy = d.name;
		try {
			const r = await api<{ disk: ExtDisk }>('/api/homelab/disks', { body: { name: d.name, on } });
			if (r.disk.warning) ui.toast(r.disk.warning);
			else
				ui.toast(
					(on ? `${d.label} encendido y montado` : `${d.label} apagado: desmontado y en reposo`) + (restarts(d).length ? ` · ${names(d)} reiniciado` : '')
				);
			await invalidateAll();
		} catch (e) {
			ui.error(e);
		} finally {
			busy = null;
		}
	}

	function stateOf(d: ExtDisk): { text: string; tone: 'on' | 'sleep' | 'off' | 'gone' } {
		if (d.stale) return { text: 'Colgado', tone: 'gone' };
		if (d.error) return { text: 'Error', tone: 'gone' };
		if (!d.present) return { text: 'Sin conexión', tone: 'gone' };
		// Desmontado: si se sabe, decir también si el motor está parado o aún gira
		if (!d.mounted) return d.power === 'active' ? { text: 'Desmontado · aún gira', tone: 'sleep' } : { text: d.power === 'standby' ? 'Apagado · parado' : 'Apagado', tone: 'off' };
		return d.power === 'standby' ? { text: 'En reposo', tone: 'sleep' } : { text: 'Encendido', tone: 'on' };
	}
	/** Los LXC encendidos que se reinician al apagar o encender este disco */
	const restarts = (d: ExtDisk) => (d.restart_containers ? (d.containers ?? []).filter((c) => c.running) : []);
	const names = (d: ExtDisk) => restarts(d).map((c) => c.name).join(' y ');
	const pctOf = (d: ExtDisk) => (d.total ? Math.round(((d.used ?? 0) / d.total) * 100) : 0);
	const level = (p: number) => (p >= 90 ? 'crit' : p >= 75 ? 'warn' : '');
	const sizeOf = (b?: number) => (b ? (b >= 1e12 ? `${(b / 1e12).toFixed(b >= 1e13 ? 0 : 1)} TB` : `${Math.round(b / 1e9)} GB`) : '');
</script>

<div class="disks" class:full>
	<h3 class="sub">Discos externos</h3>
	{#if error}
		<p class="small err">{error}</p>
	{/if}
	{#each disks as d (d.name)}
		{@const st = stateOf(d)}
		<div class="disk" class:dim={st.tone === 'off' || st.tone === 'gone'}>
			<div class="top">
				<span class="ic"><Icon name="server" size={16} /></span>
				<div class="who">
					<span class="dn">{d.label}<span class="chip {st.tone}"><span class="led"></span>{st.text}</span></span>
					<span class="meta">
						<span class="mono">{d.mount}</span>
						{#if full && d.model}· {d.model}{/if}
						{#if full && d.size}· {sizeOf(d.size)}{/if}
						{#if full && d.transport}· {d.transport.toUpperCase()}{/if}
						{#if d.smart?.temperature != null}· {d.smart.temperature} °C{/if}
					</span>
				</div>
				{#if asking === d.name}
					<span class="confirm">
						<button class="btn btn-sm btn-danger" onclick={() => power(d, false)}>Apagar</button>
						<button class="btn btn-sm btn-ghost" onclick={() => (asking = null)}>No</button>
					</span>
				{:else if d.stale}
					<button class="btn btn-sm btn-dark" disabled={busy !== null} onclick={() => power(d, true)} title="Desmonta lo colgado y lo vuelve a montar">
						<Icon name="refresh" size={14} />{busy === d.name ? 'Rehaciendo…' : 'Rehacer'}
					</button>
				{:else if d.mounted}
					<button class="btn btn-sm btn-soft" disabled={busy !== null} onclick={() => (asking = d.name)}>
						<Icon name="logout" size={14} />{busy === d.name ? 'Apagando…' : 'Apagar'}
					</button>
				{:else}
					<button class="btn btn-sm btn-dark" disabled={busy !== null || !!d.error} onclick={() => power(d, true)} title={d.present ? '' : 'El sistema no lo ve: enchúfalo y prueba'}>
						<Icon name="bolt" size={14} />{busy === d.name ? 'Encendiendo…' : 'Encender'}
					</button>
				{/if}
			</div>
			{#if asking === d.name}
				<p class="tiny muted note">
					{#if restarts(d).length}
						Se apaga {names(d)} un momento, se desmonta el disco y deja de girar, y {names(d)} vuelve a arrancar sin él.
					{:else}
						Se desmonta y deja de girar. Si algo lo está usando (un programa o un LXC), no te dejará.
					{/if}
				</p>
			{:else if busy === d.name && restarts(d).length}
				<p class="tiny muted note">Reiniciando {names(d)}… puede tardar un poco.</p>
			{:else if full && d.containers?.length}
				<p class="tiny muted note">
					Lo usa {d.containers.map((c) => c.name).join(' y ')}{d.restart_containers ? ': se reinicia al apagar o encender el disco' : ''}.
				</p>
			{/if}
			{#if d.mounted && d.total}
				{@const p = pctOf(d)}
				<div class="meter">
					<div class="bar"><div class={level(p)} style="width: {p}%"></div></div>
					<span class="v">{bytesOf(d.used ?? 0, d.total)} · {p}%</span>
				</div>
			{/if}
			{#if d.smart && d.smart.passed === false}
				<p class="small bad"><Icon name="warning" size={14} /> SMART dice que el disco está fallando: copia lo importante cuanto antes.</p>
			{:else if full && d.smart && (d.smart.reallocated || d.smart.pending)}
				<p class="small warnline">
					<Icon name="warning" size={14} />
					{d.smart.reallocated ? `${d.smart.reallocated} sectores reasignados` : ''}{d.smart.reallocated && d.smart.pending ? ' · ' : ''}{d.smart.pending
						? `${d.smart.pending} pendientes`
						: ''}: vigílalo.
				</p>
			{:else if full && d.smart?.passed}
				<p class="tiny muted ok">SMART bien{d.smart.power_on_hours ? ` · ${Math.round(d.smart.power_on_hours / 24)} días encendido en total` : ''}</p>
			{/if}
			{#if d.error}<p class="small err">{d.error}</p>{/if}
		</div>
	{/each}
</div>

<style>
	.disks {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
	.sub {
		margin: 4px 0 0;
		font-size: 14px;
	}
	.disks:not(.full) .sub {
		font-size: 12px;
		font-weight: 500;
		color: var(--muted);
	}
	.disk {
		display: flex;
		flex-direction: column;
		gap: 8px;
		padding: 10px 12px;
		border-radius: 14px;
		background: var(--chip);
	}
	.top {
		display: flex;
		align-items: center;
		gap: 10px;
	}
	.ic {
		display: grid;
		place-items: center;
		width: 30px;
		height: 30px;
		border-radius: 9px;
		background: var(--card);
		flex: none;
	}
	.who {
		display: flex;
		flex-direction: column;
		min-width: 0;
		flex: 1;
	}
	.dn {
		display: flex;
		align-items: center;
		gap: 8px;
		font-size: 14px;
		font-weight: 600;
		flex-wrap: wrap;
	}
	.meta {
		font-size: 11.5px;
		color: var(--muted);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.chip {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		font-size: 11px;
		font-weight: 500;
		padding: 2px 8px;
		border-radius: 99px;
		background: var(--card);
		color: var(--muted);
	}
	.led {
		width: 7px;
		height: 7px;
		border-radius: 9px;
		background: var(--muted-2);
	}
	.chip.on .led {
		background: var(--ok);
	}
	.chip.sleep .led {
		background: #f2a33c;
	}
	.chip.gone {
		color: var(--danger-ink);
	}
	.chip.gone .led {
		background: var(--danger);
	}
	.disk.dim .dn {
		color: var(--muted);
	}
	.confirm {
		display: inline-flex;
		gap: 6px;
	}
	.note {
		margin: 0;
	}
	.meter {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		align-items: center;
		gap: 10px;
	}
	.bar {
		height: 6px;
		background: var(--card);
		border-radius: 99px;
		overflow: hidden;
	}
	.bar div {
		height: 100%;
		border-radius: 99px;
		background: var(--ink);
	}
	.bar div.warn {
		background: #f2a33c;
	}
	.bar div.crit {
		background: var(--danger);
	}
	.v {
		font-size: 12px;
		color: var(--muted);
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
	}
	.bad,
	.warnline,
	.err {
		display: flex;
		align-items: center;
		gap: 6px;
		margin: 0;
	}
	.bad,
	.err {
		color: var(--danger-ink);
	}
	.ok {
		margin: 0;
	}
	.btn {
		flex: none;
		display: inline-flex;
		align-items: center;
		gap: 6px;
	}
</style>
