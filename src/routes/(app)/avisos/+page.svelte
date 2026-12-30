<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	import { slide } from 'svelte/transition';
	import { invalidateAll } from '$app/navigation';
	import Icon from '#lib/components/Icon.svelte';
	import NoticeFocus from '#lib/components/NoticeFocus.svelte';
	import NoticeRow from '#lib/components/NoticeRow.svelte';
	import { api } from '#lib/api.ts';
	import { KINDS } from '#lib/notices.ts';
	import { ui } from '#lib/ui.svelte.ts';
	import { addDays, localParts, shortDate } from '#lib/time.ts';

	let { data } = $props();
	const box = $derived(data.inbox);
	// El que has tocado ya sale arriba
	const unread = $derived(box.unread.filter((n) => n.id !== data.focus?.id));
	const total = $derived(box.unread.length + box.snoozed.length + box.read.length);

	// Lo ya leído, por días
	let limit = $state(30);
	const days = $derived.by(() => {
		const out: { date: string; label: string; items: typeof box.read }[] = [];
		for (const n of box.read.slice(0, limit)) {
			const date = localParts(new Date(n.at)).date;
			if (out.at(-1)?.date !== date) out.push({ date, label: date === data.today ? 'Hoy' : date === addDays(data.today, -1) ? 'Ayer' : shortDate(date), items: [] });
			out.at(-1)!.items.push(n);
		}
		return out;
	});

	async function send(body: Record<string, unknown>, done?: string) {
		try {
			const { read, ...rest } = body;
			const r = await api<{ text?: string }>('/api/avisos', { body: rest });
			// Al silenciar un tipo, el aviso desde el que lo haces queda visto
			if (read) await api('/api/avisos', { body: { op: 'read', id: read } });
			const text = r.text ?? done;
			if (text) ui.toast(text);
			await invalidateAll();
		} catch (e) {
			ui.error(e);
		}
	}
	const slow = { duration: typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 180 };
</script>

<svelte:head><title>Avisos · dash.</title></svelte:head>

<div class="wrap">
	<header class="top">
		<div>
			<h1 class="serif">Avisos</h1>
			<p class="muted small">{box.unread.length ? `${box.unread.length} sin leer` : 'Nada sin leer'}</p>
		</div>
		<div class="tools">
			{#if box.unread.length > 1}
				<button class="btn btn-sm" onclick={() => send({ op: 'readAll', id: box.lastId })}><Icon name="check" size={14} />Todo visto</button>
			{/if}
			<a class="btn btn-icon btn-ghost" href="/ajustes/avisos" aria-label="Ajustes de avisos" title="Ajustes de avisos"><Icon name="sliders" /></a>
		</div>
	</header>

	{#if data.focus}<NoticeFocus n={data.focus} {send} />{/if}

	{#if !total}
		<section class="card empty">
			<Icon name="bell" size={24} />
			<p>Aquí se queda todo lo que te avise, por la app o por Telegram, durante 30 días.</p>
		</section>
	{/if}

	{#if unread.length}
		<section class="card list" aria-label="Sin leer">
			{#each unread as n (n.id)}<div class="item" out:slide={slow}><NoticeRow {n} today={data.today} {send} /></div>{/each}
		</section>
	{/if}

	{#if box.snoozed.length}
		<section class="group">
			<h2 class="small muted">Pospuestos</h2>
			<div class="card list">
				{#each box.snoozed as n (n.id)}<div class="item"><NoticeRow {n} today={data.today} {send} /></div>{/each}
			</div>
		</section>
	{/if}

	{#each days as d (d.date)}
		<section class="group">
			<h2 class="small muted">{d.label}</h2>
			<div class="card list">
				{#each d.items as n (n.id)}<div class="item"><NoticeRow {n} today={data.today} {send} /></div>{/each}
			</div>
		</section>
	{/each}
	{#if box.read.length > limit}
		<button class="btn btn-ghost btn-sm center" onclick={() => (limit += 60)}>Ver más antiguos</button>
	{/if}

	{#if box.mutes.length}
		<section class="group">
			<h2 class="small muted">Silenciados</h2>
			<div class="card list">
				{#each box.mutes as m (m.kind)}
					<div class="item mute">
						<Icon name="bell-off" size={16} />
						<span class="name">{KINDS[m.kind].label}</span>
						<span class="small muted until">{m.until ? `hasta el ${shortDate(localParts(new Date(m.until)).date)}` : ''}</span>
						<button class="btn btn-soft btn-sm" onclick={() => send({ op: 'unmute', kind: m.kind }, 'Vuelven a sonar')}>Que suenen</button>
					</div>
				{/each}
			</div>
		</section>
	{/if}
</div>

<style>
	.wrap {
		width: 100%;
		max-width: 720px;
		margin: 0 auto;
		display: flex;
		flex-direction: column;
		gap: 20px;
	}
	.top {
		display: flex;
		align-items: flex-end;
		justify-content: space-between;
		gap: 12px;
	}
	h1 {
		margin: 0;
		font-size: 40px;
		line-height: 1.05;
	}
	.top p {
		margin: 4px 0 0;
	}
	.tools {
		display: flex;
		align-items: center;
		gap: 4px;
	}
	.list {
		padding: 4px 24px;
	}
	.item + .item {
		border-top: 1px solid var(--line-soft);
	}
	.group {
		display: flex;
		flex-direction: column;
		gap: 10px;
	}
	h2 {
		margin: 0;
		padding-left: 4px;
		font-weight: 500;
	}
	h2::first-letter {
		text-transform: uppercase;
	}
	.empty {
		display: grid;
		justify-items: center;
		gap: 10px;
		padding: 48px 24px;
		text-align: center;
		color: var(--muted);
	}
	.empty p {
		margin: 0;
		max-width: 34ch;
	}
	.center {
		align-self: center;
	}
	.mute {
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 12px 0;
	}
	.name {
		font-weight: 500;
	}
	.until {
		flex: 1;
	}
	@media (max-width: 899px) {
		.list {
			padding: 2px 16px;
		}
	}
</style>
