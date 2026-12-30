<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	import { onMount } from 'svelte';
	import { api } from '#lib/api.ts';
	import { ui } from '#lib/ui.svelte.ts';
	import { timeAgo } from '#lib/time.ts';
	import Icon from '#lib/components/Icon.svelte';
	import type { Check } from '#lib/server/diagnostics.ts';
	import type { LoggedError } from '#lib/server/errlog.ts';

	let { data } = $props();

	let checks = $state<Check[]>([]);
	let errors = $state<LoggedError[]>([]);
	let loading = $state(true);
	let at = $state(0);

	async function run() {
		loading = true;
		try {
			const r = await api<{ checks: Check[]; errors: LoggedError[]; at: number }>('/api/diagnostics');
			checks = r.checks;
			errors = r.errors;
			at = r.at;
		} catch (e) {
			ui.error(e);
		} finally {
			loading = false;
		}
	}
	onMount(run);

	async function clear() {
		try {
			await api('/api/diagnostics', { method: 'DELETE', body: {} });
			errors = [];
		} catch (e) {
			ui.error(e);
		}
	}

	const groups = $derived.by(() => {
		const m = new Map<string, Check[]>();
		for (const c of checks) m.set(c.group, [...(m.get(c.group) ?? []), c]);
		return [...m];
	});
	const count = (s: Check['state']) => checks.filter((c) => c.state === s).length;
	const LABEL: Record<Check['state'], string> = { ok: 'Bien', warn: 'Revisar', error: 'Falla', off: 'Sin usar' };

	function copy() {
		const lines = [
			`dash ${data.version} · Node ${data.node} · ${data.timezone}`,
			...checks.map((c) => `[${c.state}] ${c.group} › ${c.name}: ${c.detail}`),
			'',
			...errors.slice(0, 20).map((e) => `${new Date(e.at).toISOString()} ${e.level}${e.count > 1 ? ` x${e.count}` : ''}: ${e.text}`)
		];
		navigator.clipboard.writeText(lines.join('\n')).then(
			() => ui.toast('Copiado'),
			() => ui.toast('No he podido copiar', 'error')
		);
	}
</script>

<svelte:head><title>Diagnóstico</title></svelte:head>

<section class="card top">
	<div>
		<h2 class="card-title">Diagnóstico</h2>
		<p class="small muted">
			Comprueba de verdad cada servicio que usa el dashboard (les llama uno a uno), qué falla y cómo arreglarlo.
		</p>
	</div>
	<div class="btns">
		<button class="btn btn-soft btn-sm" onclick={copy} disabled={loading || !checks.length}>Copiar informe</button>
		<button class="btn btn-dark btn-sm" onclick={run} disabled={loading}>{loading ? 'Comprobando…' : 'Comprobar otra vez'}</button>
	</div>
</section>

{#if checks.length}
	<div class="sum">
		<span class="s ok"><b>{count('ok')}</b> bien</span>
		<span class="s warn"><b>{count('warn')}</b> por revisar</span>
		<span class="s error"><b>{count('error')}</b> fallan</span>
		<span class="s off"><b>{count('off')}</b> sin usar</span>
	</div>
{/if}

{#if loading && !checks.length}
	<section class="card"><p class="muted small">Llamando a cada servicio…</p></section>
{/if}

{#each groups as [group, list] (group)}
	<section class="card">
		<h2 class="card-title">{group}</h2>
		<ul class="checks">
			{#each list as c (c.id)}
				<li class={c.state}>
					<span class="st" title={LABEL[c.state]}>
						{#if c.state === 'ok'}<Icon name="check" size={13} stroke={3} />{:else if c.state === 'off'}–{:else}!{/if}
					</span>
					<div class="body">
						<div class="l1">
							<b>{c.name}</b>
							<span class="tag">{LABEL[c.state]}</span>
							{#if c.ms !== undefined && c.ms > 400}<span class="tiny muted mono">{(c.ms / 1000).toFixed(1)} s</span>{/if}
						</div>
						<p class="detail" translate={c.state === 'ok' ? 'no' : undefined}>{c.detail}</p>
						{#if c.fix && c.state !== 'ok'}<p class="fix">{c.fix}</p>{/if}
					</div>
				</li>
			{/each}
		</ul>
	</section>
{/each}

<section class="card">
	<div class="eh">
		<h2 class="card-title">Últimos errores del servidor</h2>
		{#if errors.length}<button class="btn btn-soft btn-sm" onclick={clear}>Vaciar</button>{/if}
	</div>
	{#if errors.length}
		<ul class="errs" translate="no">
			{#each errors as e, i (i)}
				<li class={e.level}>
					<span class="tiny muted">{timeAgo(e.at)}{e.count > 1 ? ` · ×${e.count}` : ''}</span>
					<code>{e.text}</code>
				</li>
			{/each}
		</ul>
	{:else}
		<p class="small muted">Ninguno desde que arrancó ({timeAgo(data.upSince)}).</p>
	{/if}
	<p class="tiny muted foot">dash {data.version} · Node {data.node} · {data.timezone} · en marcha desde {timeAgo(data.upSince)}{at ? ` · comprobado ${timeAgo(at)}` : ''}</p>
</section>

<style>
	.top {
		display: flex;
		justify-content: space-between;
		gap: 12px;
		align-items: flex-start;
		flex-wrap: wrap;
	}
	.top p {
		margin: 4px 0 0;
		max-width: 52ch;
	}
	.btns {
		display: flex;
		gap: 8px;
	}
	.sum {
		display: flex;
		gap: 8px;
		flex-wrap: wrap;
	}
	.s {
		border: 1px solid var(--line);
		background: var(--card);
		border-radius: 999px;
		padding: 6px 12px;
		font-size: 13px;
		color: var(--muted);
	}
	.s b {
		color: var(--ink);
	}
	.s.error b {
		color: var(--danger-ink);
	}
	.checks {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		gap: 12px;
	}
	.checks li {
		display: grid;
		grid-template-columns: 22px minmax(0, 1fr);
		gap: 10px;
	}
	.st {
		width: 22px;
		height: 22px;
		border-radius: 50%;
		display: grid;
		place-items: center;
		font-size: 12px;
		font-weight: 700;
		background: var(--chip);
		color: var(--muted);
	}
	.ok .st {
		background: var(--ink);
		color: var(--bg);
	}
	.warn .st {
		background: #f3c969;
		color: #3b2c00;
	}
	.error .st {
		background: var(--danger-ink);
		color: #fff;
	}
	.l1 {
		display: flex;
		gap: 8px;
		align-items: baseline;
		flex-wrap: wrap;
		font-size: 14px;
	}
	.tag {
		font-size: 11.5px;
		color: var(--muted);
	}
	.error .tag {
		color: var(--danger-ink);
		font-weight: 600;
	}
	.detail {
		margin: 2px 0 0;
		font-size: 13px;
		color: var(--muted);
		overflow-wrap: anywhere;
	}
	.off b {
		color: var(--muted);
		font-weight: 500;
	}
	.fix {
		margin: 4px 0 0;
		font-size: 13px;
		overflow-wrap: anywhere;
	}
	.eh {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 8px;
	}
	.errs {
		list-style: none;
		margin: 8px 0 0;
		padding: 0;
		display: grid;
		gap: 8px;
		max-height: 380px;
		overflow: auto;
	}
	.errs li {
		display: grid;
		gap: 2px;
	}
	.errs code {
		font-family: var(--font-mono);
		font-size: 12px;
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}
	.errs .error code {
		color: var(--danger-ink);
	}
	.foot {
		margin: 12px 0 0;
	}
</style>
