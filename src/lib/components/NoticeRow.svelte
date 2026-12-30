<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	// Un aviso de la bandeja: se toca para verlo entero; debajo, lo que se puede hacer con él
	import Icon from './Icon.svelte';
	import { canMute, KINDS, type SnoozeOp } from '#lib/notices.ts';
	import { addDays, hhmm, localParts, shortDate } from '#lib/time.ts';
	import type { InboxItem } from '#lib/server/inbox.ts';

	type Send = (body: Record<string, unknown>, done?: string) => Promise<void>;
	let { n, today, send }: { n: InboxItem; today: string; send: Send } = $props();

	let open = $state(false);
	let panel = $state<'snooze' | 'mute' | null>(null);
	let busy = $state(false);

	const kind = $derived(KINDS[n.kind]);
	const uid = $props.id();

	const VIA: Record<string, string> = { app: 'la app', telegram: 'Telegram', ha: 'Home Assistant', speaker: 'el altavoz' };
	const SNOOZE: Record<SnoozeOp, string> = { hora: 'En 1 hora', noche: 'Esta noche', manana: 'Mañana' };
	function when(t: number) {
		const d = localParts(new Date(t)).date;
		const time = hhmm(new Date(t));
		return d === today ? time : d === addDays(today, -1) ? `ayer, ${time}` : d === addDays(today, 1) ? `mañana, ${time}` : `${shortDate(d)}, ${time}`;
	}

	async function run(body: Record<string, unknown>, done?: string) {
		busy = true;
		await send(body, done);
		busy = false;
		panel = null;
	}
	const toggle = (p: 'snooze' | 'mute') => (panel = panel === p ? null : p);
</script>

<article class="row" class:unread={n.unread} aria-label={n.title}>
	<button class="head" onclick={() => (open = !open)} aria-expanded={open} aria-controls="{uid}-more">
		<span class="ic"><Icon name={kind.icon} size={18} /></span>
		<span class="txt">
			<span class="meta tiny">
				<span class="muted">{kind.label}</span>
				{#if n.older.length}<span class="times mono" title="Veces que ha llegado">×{n.older.length + 1}</span>{/if}
				<span class="at muted mono">{when(n.snoozed && n.nextAt ? n.nextAt : n.at)}</span>
			</span>
			<span class="title" translate="no">{n.title}</span>
			{#if n.body}<span class="body small" class:clamp={!open} translate="no">{n.body}</span>{/if}
			{#if n.result && !n.unread}<span class="result tiny"><Icon name="check" size={12} /><span>{n.result}</span></span>{/if}
			{#if n.status === 'failed'}<span class="bad tiny">No te llegó al móvil</span>{/if}
		</span>
	</button>

	{#if open}
		<div class="more" id="{uid}-more">
			{#if n.older.length}
				<ul class="plain older small">
					{#each n.older as o (o.id)}
						<li><span class="mono tiny muted">{when(o.at)}</span><span translate="no">{o.title === n.title ? o.body || o.title : o.title}</span></li>
					{/each}
				</ul>
			{/if}
			<p class="tiny muted via">
				{#if n.status === 'sent'}Por {n.by.map((c) => VIA[c] ?? c).join(' y ')}
				{:else if n.status === 'muted'}Silenciado: no ha sonado
				{:else if n.status === 'held'}<span>Suena {when(n.nextAt ?? n.at)}</span>
				{:else if n.status === 'failed'}<span translate="no">{n.error}</span>
				{:else if n.status === 'seen'}Lo viste aquí antes de que sonara
				{:else if n.status === 'skipped'}Sin canal por el que avisar
				{:else}Reintentando{/if}
			</p>
		</div>
	{/if}

	{#if n.unread || open}
		<div class="act">
			{#each n.ops as b, i (b.op)}
				<button class="btn btn-sm {i === 0 ? 'btn-dark' : 'btn-soft'}" onclick={() => run({ op: 'act', id: n.id, action: b.op })} disabled={busy}>{b.text}</button>
			{/each}
			{#if n.path && (open || !n.ops.length)}
				<a class="btn btn-sm {n.ops.length ? 'btn-soft' : 'btn-dark'}" href={n.path} onclick={() => n.unread && send({ op: 'read', id: n.id })}>Abrir</a>
			{/if}
			{#if n.snoozed}
				<button class="btn btn-sm btn-soft" onclick={() => run({ op: 'cancel', id: n.id }, 'Ya no te lo recuerdo')} disabled={busy}>Quitar</button>
			{:else if n.unread}
				<button class="btn btn-sm btn-soft" onclick={() => run({ op: 'read', id: n.id })} disabled={busy}>Visto</button>
			{:else if !n.result}
				<button class="btn btn-sm btn-soft" onclick={() => run({ op: 'unread', id: n.id })} disabled={busy}>Marcar sin leer</button>
			{/if}
			<span class="icons">
				{#if n.snooze.length}
					<button class="btn btn-icon btn-ghost" class:on={panel === 'snooze'} onclick={() => toggle('snooze')} aria-expanded={panel === 'snooze'} aria-label="Posponer" title="Posponer"><Icon name="clock" /></button>
				{/if}
				{#if canMute(n.kind)}
					<button class="btn btn-icon btn-ghost" class:on={panel === 'mute'} onclick={() => toggle('mute')} aria-expanded={panel === 'mute'} aria-label="Silenciar" title="Silenciar"><Icon name="bell-off" /></button>
				{/if}
			</span>
		</div>
		{#if panel === 'snooze'}
			<div class="panel">
				{#each n.snooze as s (s.op)}
					<button class="opt" onclick={() => run({ op: 'snooze', id: n.id, when: s.op })} disabled={busy}><span>{SNOOZE[s.op]}</span><span class="mono tiny muted">{hhmm(new Date(s.at))}</span></button>
				{/each}
			</div>
		{:else if panel === 'mute'}
			<div class="panel mute">
				<p class="small"><b>{kind.label}</b><span class="muted">Seguirán llegando aquí, pero sin sonar. Tampoco los importantes.</span></p>
				<button class="opt" onclick={() => run({ op: 'mute', kind: n.kind, days: 7, read: n.id }, 'Silenciado una semana')} disabled={busy}>Una semana</button>
				<button class="opt" onclick={() => run({ op: 'mute', kind: n.kind, days: null, read: n.id }, 'Silenciado')} disabled={busy}>Hasta que lo cambie</button>
			</div>
		{/if}
	{/if}
</article>

<style>
	.row {
		padding: 16px 0;
		display: flex;
		flex-direction: column;
		gap: 12px;
	}
	.head {
		display: flex;
		align-items: flex-start;
		gap: 14px;
		width: 100%;
		padding: 0;
		border: 0;
		background: none;
		text-align: left;
	}
	.ic {
		display: grid;
		place-items: center;
		width: 40px;
		height: 40px;
		border-radius: 12px;
		flex-shrink: 0;
		background: var(--chip);
		color: var(--muted);
	}
	.unread .ic {
		background: var(--pop-bg);
		color: var(--pop-ink);
	}
	.txt {
		display: flex;
		flex-direction: column;
		gap: 3px;
		flex: 1;
		min-width: 0;
	}
	.meta {
		display: flex;
		align-items: center;
		gap: 8px;
	}
	.at {
		margin-left: auto;
	}
	.times {
		background: var(--chip);
		border-radius: 99px;
		padding: 0 7px;
		font-weight: 600;
	}
	.title {
		font-size: 15px;
		line-height: 1.35;
		overflow-wrap: anywhere;
	}
	.unread .title {
		font-weight: 600;
	}
	.body {
		color: var(--muted);
		line-height: 1.5;
		white-space: pre-line;
		overflow-wrap: anywhere;
	}
	.clamp {
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}
	.result {
		display: flex;
		align-items: center;
		gap: 5px;
		color: var(--muted);
	}
	.bad {
		color: var(--danger-ink);
	}
	.more,
	.act,
	.panel {
		margin-left: 54px;
	}
	.more {
		display: grid;
		gap: 10px;
	}
	.older {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		gap: 6px;
	}
	.older li {
		display: flex;
		gap: 12px;
		align-items: baseline;
		overflow-wrap: anywhere;
	}
	.older .mono {
		min-width: 42px;
		flex-shrink: 0;
	}
	.via {
		margin: 0;
		overflow-wrap: anywhere;
	}
	.act {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px;
	}
	.act .btn-sm {
		height: 40px;
	}
	.icons {
		display: flex;
		margin-left: auto;
		color: var(--muted);
	}
	.icons .btn {
		height: 40px;
		width: 42px;
		color: inherit;
	}
	.icons .on {
		background: var(--chip);
		color: var(--ink);
	}
	.panel {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		padding: 10px;
		border-radius: 16px;
		background: var(--chip);
	}
	.panel p {
		flex-basis: 100%;
		margin: 2px 4px 4px;
		display: grid;
		gap: 2px;
		line-height: 1.45;
	}
	.opt {
		flex: 1;
		min-height: 48px;
		min-width: 84px;
		padding: 6px 10px;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		border: 1px solid var(--line);
		border-radius: 12px;
		background: var(--card);
		font-size: 13px;
		font-weight: 500;
	}
	@media (max-width: 599px) {
		.act,
		.panel {
			margin-left: 0;
		}
	}
</style>
