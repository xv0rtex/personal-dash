<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	import Icon from './Icon.svelte';
	import { daysUntil, dueLabel, dueLoad, SIZE_LABEL, type ProjectStatus } from '#lib/projects.ts';
	import type { Project } from '#lib/server/projects.ts';

	let {
		project: p,
		move,
		highlight = false
	}: { project: Project; move: (p: Project, s: ProjectStatus) => void; highlight?: boolean } = $props();

	function ago(ms: number) {
		const d = Math.floor((Date.now() - ms) / 86400000);
		if (d <= 0) return 'hoy';
		if (d === 1) return 'ayer';
		if (d < 14) return `hace ${d} días`;
		if (d < 60) return `hace ${Math.round(d / 7)} semanas`;
		return `hace ${Math.round(d / 30)} meses`;
	}

	const when = $derived(
		p.status === 'progress' && p.started_at
			? `Empezado ${ago(p.started_at)}`
			: p.status === 'done' && p.done_at
				? `Terminado ${ago(p.done_at)}`
				: p.status === 'waiting'
					? `Parado ${ago(p.updated_at)}`
					: `Apuntado ${ago(p.created_at)}`
	);
	const due = $derived.by(() => {
		if (!p.next_due) return null;
		const n = daysUntil(p.next_due.date);
		return {
			label: dueLabel(p.next_due.date),
			what: p.next_due.text === 'Entrega' ? 'Entrega' : p.next_due.text,
			tone: n < 0 ? 'late' : n <= 2 ? 'soon' : n <= 7 ? 'week' : ''
		};
	});
	// La carga real hasta la entrega: pasos que quedan y si el ritmo llega
	const load = $derived.by(() => {
		if (!p.due_date || p.status === 'done') return null;
		const l = dueLoad(p, p.due_date);
		return l.state === 'ok' || l.state === 'behind' ? l : null;
	});
	const host = $derived.by(() => {
		try {
			return p.link ? new URL(p.link).host.replace(/^www\./, '') : '';
		} catch {
			return '';
		}
	});
</script>

<article class="pc st-{p.status}" class:hl={highlight} id="p-{p.id}">
	<a class="body" href="/proyectos/{p.id}">
		<span class="t" translate="no">{p.title}</span>
		{#if p.next_step}
			<span class="next">
				<Icon name={p.status === 'waiting' ? 'clock' : 'arrow'} size={13} />
				<span translate="no">{p.next_step}</span>
			</span>
		{/if}
		{#if due}
			<span class="due {due.tone}">
				<Icon name="calendar" size={13} />
				<span class="dw">{due.what}</span>
				<b>{due.label}</b>
			</span>
		{/if}
		{#if load}
			<span class="load" class:behind={load.state === 'behind'}>
				{load.label}{#if load.state === 'behind'}{' · vas tarde'}{/if}{#if load.pace}{` · ${load.pace}`}{/if}
			</span>
		{/if}
		{#if p.tags.length || p.size}
			<span class="meta">
				{#if p.size}<span class="size">{SIZE_LABEL[p.size]}</span>{/if}
				{#each p.tags as t}<span class="tag mono">#{t}</span>{/each}
			</span>
		{/if}
		{#if p.mode === 'phases' && p.phases_total}
			<span class="phase-l" title="Fase {p.current_phase ? p.current_phase.index : p.phases_total} de {p.phases_total}">
				<span class="dots" aria-hidden="true">{#each Array(Math.min(p.phases_total, 8)) as _, k}<span class:on={k < p.phases_done} class:cur={p.current_phase && k === p.current_phase.index - 1}></span>{/each}</span>
				{#if p.current_phase}<span>Fase {p.current_phase.index}/{p.phases_total} · <span translate="no">{p.current_phase.title}</span></span>{:else}<span>Fases completadas</span>{/if}
			</span>
		{/if}
		{#if p.steps_total}
			<span class="prog" title="{p.steps_done} de {p.steps_total} pasos">
				<span class="bar"><span style="width: {Math.round((p.steps_done / p.steps_total) * 100)}%"></span></span>
				<span class="pn mono">{p.steps_done}/{p.steps_total}</span>
			</span>
		{/if}
	</a>
	<footer>
		<span class="when">{when}</span>
		{#if p.reminders_pending}
			<span class="ic bell" title="{p.reminders_pending} {p.reminders_pending === 1 ? 'aviso pendiente' : 'avisos pendientes'}"><Icon name="bell" size={14} /></span>
		{/if}
		{#if p.link}
			<a class="ic" href={p.link} target="_blank" rel="noopener noreferrer" title={host} aria-label="Abrir enlace ({host})">
				<Icon name="link" size={15} />
			</a>
		{/if}
		<span class="acts">
			{#if p.status === 'idea'}
				<button class="act go" onclick={() => move(p, 'progress')}><Icon name="play" size={13} />Empezar</button>
			{:else if p.status === 'progress'}
				<button class="act ic" onclick={() => move(p, 'waiting')} aria-label="Pasar a esperando" title="Esperando"><Icon name="pause" size={14} /></button>
				<button class="act" onclick={() => move(p, 'done')}><Icon name="check" size={14} />Hecho</button>
			{:else if p.status === 'waiting'}
				<button class="act go" onclick={() => move(p, 'progress')}><Icon name="play" size={13} />Retomar</button>
			{:else}
				<button class="act" onclick={() => move(p, 'progress')}><Icon name="undo" size={14} />Reabrir</button>
			{/if}
		</span>
	</footer>
</article>

<style>
	.pc {
		position: relative;
		background: var(--card);
		border: 1px solid var(--line-soft);
		border-radius: 20px;
		display: flex;
		flex-direction: column;
		transition:
			box-shadow 0.2s,
			transform 0.2s;
	}
	.pc::before {
		content: '';
		position: absolute;
		left: 0;
		top: 18px;
		width: 3px;
		height: 18px;
		border-radius: 0 3px 3px 0;
		background: var(--st);
	}
	.st-idea {
		--st: var(--muted-2);
	}
	.st-progress {
		--st: var(--accent);
	}
	.st-waiting {
		--st: #f2a33c;
	}
	.st-done {
		--st: var(--ok);
	}
	.st-done .t {
		color: var(--muted);
	}
	.pc:hover {
		box-shadow: 0 10px 30px -18px rgb(21 22 26 / 0.35);
	}
	.hl {
		animation: hl 1.6s ease-out;
		box-shadow: 0 0 0 3px var(--accent);
	}
	.body {
		all: unset;
		cursor: pointer;
		display: flex;
		flex-direction: column;
		gap: 8px;
		padding: 16px 16px 10px 18px;
		min-width: 0;
	}
	.body {
		color: inherit;
		text-decoration: none;
	}
	.prog {
		display: flex;
		align-items: center;
		gap: 8px;
	}
	.bar {
		flex: 1;
		height: 5px;
		border-radius: 99px;
		background: var(--chip);
		overflow: hidden;
	}
	.bar span {
		display: block;
		height: 100%;
		border-radius: 99px;
		background: var(--ink);
	}
	.st-progress .bar span {
		background: var(--accent);
		box-shadow: inset 0 0 0 1px rgb(0 0 0 / 0.06);
	}
	.pn {
		font-size: 11px;
		color: var(--muted);
	}
	.body:focus-visible {
		outline: 2px solid var(--ink);
		border-radius: 20px;
	}
	.t {
		font-size: 15px;
		font-weight: 600;
		line-height: 1.3;
		overflow-wrap: anywhere;
	}
	.next {
		display: flex;
		gap: 6px;
		align-items: flex-start;
		font-size: 13px;
		color: var(--muted);
		line-height: 1.35;
	}
	.next :global(svg) {
		flex-shrink: 0;
		margin-top: 2px;
	}
	.meta {
		display: flex;
		flex-wrap: wrap;
		gap: 4px;
	}
	.load {
		font-size: 12px;
		color: var(--muted);
	}
	.load.behind {
		color: var(--danger-ink);
		font-weight: 500;
	}
	.due {
		display: flex;
		align-items: center;
		gap: 6px;
		font-size: 12px;
		color: var(--muted);
		min-width: 0;
	}
	.due :global(svg) {
		flex-shrink: 0;
	}
	.dw {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.due b {
		flex-shrink: 0;
		font-weight: 600;
		color: var(--ink);
		padding: 1px 7px;
		border-radius: 99px;
		background: var(--chip);
	}
	.due.week b {
		background: var(--blue-bg);
		color: var(--blue-ink);
	}
	.due.soon b,
	.due.late b {
		background: var(--danger-bg);
		color: var(--danger-ink);
	}
	.bell {
		width: 24px;
	}
	.size,
	.tag {
		font-size: 11px;
		padding: 3px 8px;
		border-radius: 99px;
		background: var(--chip);
		color: var(--muted);
	}
	.size {
		font-weight: 600;
		color: var(--ink);
	}
	footer {
		display: flex;
		align-items: center;
		gap: 6px;
		padding: 0 10px 10px 18px;
		min-height: 36px;
	}
	.when {
		font-size: 12px;
		color: var(--muted-2);
		flex: 1;
		min-width: 0;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.acts {
		display: flex;
		gap: 4px;
	}
	.act {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		height: 30px;
		padding: 0 11px;
		border-radius: 99px;
		border: 0;
		background: var(--chip);
		color: var(--ink);
		font-size: 12px;
		font-weight: 600;
	}
	.act:hover,
	.act.go:hover {
		background: var(--ink);
		color: var(--bg);
	}
	.st-waiting .act.go {
		background: var(--ink);
		color: var(--bg);
	}
	.ic {
		display: inline-grid;
		place-items: center;
		width: 30px;
		height: 30px;
		padding: 0;
		border-radius: 99px;
		color: var(--muted);
	}
	a.ic:hover {
		background: var(--chip);
		color: var(--ink);
	}
	@keyframes hl {
		0% {
			transform: scale(1.03);
		}
		100% {
			transform: scale(1);
		}
	}
	.phase-l {
		display: flex;
		align-items: center;
		gap: 8px;
		font-size: 12.5px;
		color: var(--muted);
		min-width: 0;
	}
	.phase-l > span:last-child {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		min-width: 0;
	}
	.dots {
		display: inline-flex;
		gap: 3px;
		flex: none;
	}
	.dots span {
		width: 7px;
		height: 7px;
		border-radius: 50%;
		border: 1.5px solid var(--line);
	}
	.dots span.on {
		background: var(--ink);
		border-color: var(--ink);
	}
	.dots span.cur {
		border-color: var(--ink);
	}
</style>
