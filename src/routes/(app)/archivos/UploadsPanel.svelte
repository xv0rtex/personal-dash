<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	import Icon from '#lib/components/Icon.svelte';
	import { claudePath, fileHref, fileSize, joinPath } from '#lib/files.ts';
	import { uploads } from './uploads.svelte.ts';

	let open = $state(true);
	const active = $derived(uploads.active.length);
	const failed = $derived(uploads.list.filter((u) => u.status === 'error').length);
	const pct = $derived(Math.round(uploads.progress * 100));
</script>

{#if uploads.list.length}
	<aside class="panel card" aria-label="Subidas">
		<button class="head" onclick={() => (open = !open)} aria-expanded={open}>
			<Icon name={active ? 'upload' : failed ? 'warning' : 'check'} size={16} />
			<span class="h">
				{#if active}Subiendo {active} · {pct}%{:else if failed}{failed} {failed === 1 ? 'no se ha subido' : 'no se han subido'}{:else}Subido{/if}
			</span>
			<Icon name={open ? 'next' : 'back'} size={14} class="rot" />
		</button>
		{#if active}<div class="bar"><span style="width: {pct}%"></span></div>{/if}
		{#if open}
			<ul>
				{#each uploads.list as u (u.key)}
					<li class={u.status}>
						<span class="n">
							{#if u.status === 'done' && u.path}
								<a href={fileHref(u.path)}>{u.path.split('/').pop()}</a>
							{:else}
								{u.name}
							{/if}
						</span>
						<span class="m small muted">
							{#if u.status === 'uploading'}{fileSize(u.sent)} de {fileSize(u.size)}
							{:else if u.status === 'queued'}En cola · {fileSize(u.size)}
							{:else if u.status === 'error'}{u.error}
							{:else if u.status === 'cancelled'}Cancelado
							{:else}{claudePath(joinPath(u.dir))}{/if}
						</span>
						{#if u.status === 'uploading' || u.status === 'queued'}
							<button class="x" aria-label="Cancelar {u.name}" onclick={() => uploads.cancel(u.key)}><Icon name="close" size={14} /></button>
						{:else if u.status === 'error'}
							<button class="x" aria-label="Reintentar {u.name}" onclick={() => uploads.retry(u.key)}><Icon name="refresh" size={14} /></button>
						{/if}
					</li>
				{/each}
			</ul>
			{#if !active}<button class="clear small" onclick={() => uploads.clear()}>Quitar la lista</button>{/if}
		{/if}
	</aside>
{/if}

<style>
	.panel {
		position: fixed;
		right: 20px;
		bottom: 20px;
		z-index: 60;
		width: min(360px, calc(100vw - 32px));
		padding: 0;
		overflow: hidden;
		box-shadow: var(--shadow-pop);
	}
	.head {
		width: 100%;
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 12px 14px;
		border: 0;
		background: transparent;
		color: var(--ink);
		font: inherit;
		font-weight: 600;
		font-size: 14px;
		cursor: pointer;
	}
	.h {
		flex: 1;
		text-align: left;
	}
	.head :global(.rot) {
		transform: rotate(90deg);
	}
	.bar {
		height: 3px;
		background: var(--chip);
	}
	.bar span {
		display: block;
		height: 100%;
		background: var(--ink);
		transition: width 0.3s;
	}
	ul {
		list-style: none;
		margin: 0;
		padding: 4px 0;
		max-height: 260px;
		overflow: auto;
		border-top: 1px solid var(--line-soft);
	}
	li {
		display: grid;
		grid-template-columns: 1fr auto;
		column-gap: 8px;
		padding: 7px 14px;
	}
	.n {
		font-size: 13.5px;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.n a {
		color: var(--ink);
	}
	.m {
		grid-column: 1;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.error .m {
		color: var(--danger-ink);
	}
	.cancelled {
		opacity: 0.55;
	}
	.x {
		grid-row: 1 / 3;
		grid-column: 2;
		align-self: center;
		width: 28px;
		height: 28px;
		border: 0;
		border-radius: 8px;
		background: var(--chip);
		color: var(--muted);
		display: grid;
		place-items: center;
		cursor: pointer;
	}
	.clear {
		display: block;
		width: 100%;
		border: 0;
		border-top: 1px solid var(--line-soft);
		background: transparent;
		color: var(--muted);
		padding: 9px;
		cursor: pointer;
	}
	@media (max-width: 720px) {
		.panel {
			right: 16px;
			bottom: calc(84px + env(safe-area-inset-bottom));
		}
	}
</style>
