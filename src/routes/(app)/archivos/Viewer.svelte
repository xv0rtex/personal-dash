<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	import { goto } from '$app/navigation';
	import Icon from '#lib/components/Icon.svelte';
	import { claudePath, fileDate, fileHref, fileSize, joinPath, KIND_LABEL, parentOf, rawUrl, type Entry } from '#lib/files.ts';
	import Editor from './Editor.svelte';
	import Prompt, { type PromptSpec } from './Prompt.svelte';
	import { askClaude, copyClaudePath, moveSpec, renameSpec, trashSpec } from './ops.ts';

	let { file, text }: { file: Entry; text: string | null } = $props();
	// svelte-ignore state_referenced_locally
	let cur = $state(file);
	let prompt = $state<PromptSpec | null>(null);
	let menu = $state(false);
	const editable = $derived((cur.kind === 'markdown' || cur.kind === 'text') && text !== null);
</script>

<svelte:window onclick={() => (menu = false)} />

<div class="top">
	<div class="t">
		<h1 class="serif" title={cur.name} translate="no">{cur.name}</h1>
		<p class="sub">{KIND_LABEL[cur.kind]} · {fileSize(cur.size)} · {fileDate(cur.mtime)}</p>
	</div>
	<div class="acts">
		<a class="btn" href={rawUrl(cur, true)} download={cur.name}><Icon name="download" size={16} /><span class="nl">Descargar</span></a>
		{#if !editable && cur.kind !== 'other'}
			<a class="btn" href={rawUrl(cur)} target="_blank" rel="noopener"><Icon name="external" size={16} /><span class="nl">Abrir</span></a>
		{/if}
		<div class="wrap">
			<button
				class="btn btn-icon"
				aria-label="Más opciones"
				aria-expanded={menu}
				onclick={(e) => {
					e.stopPropagation();
					menu = !menu;
				}}><Icon name="more" /></button
			>
			{#if menu}
				<div class="menu" role="menu">
					<button role="menuitem" onclick={() => (prompt = renameSpec(cur, (to) => goto(fileHref(to.path), { replaceState: true })))}><Icon name="edit" size={16} />Renombrar</button>
					<button role="menuitem" onclick={() => (prompt = moveSpec([cur], (dest) => goto(fileHref(joinPath(dest, cur.name)), { replaceState: true })))}><Icon name="move" size={16} />Mover</button>
					<button role="menuitem" onclick={() => copyClaudePath(cur.path)}><Icon name="copy" size={16} />Copiar la ruta para Claude</button>
					<button role="menuitem" onclick={() => askClaude(cur)}><Icon name="sparkle" size={16} />Preguntar a Claude</button>
					<button role="menuitem" class="danger" onclick={() => (prompt = trashSpec([cur], () => goto(fileHref(parentOf(cur.path)), { replaceState: true })))}><Icon name="trash" size={16} />Borrar</button>
				</div>
			{/if}
		</div>
	</div>
</div>

<div class="body">
	{#if editable}
		<Editor file={cur} initial={text ?? ''} onsaved={(e) => (cur = e)} />
	{:else if cur.kind === 'image'}
		<a class="media card img" href={rawUrl(cur)} target="_blank" rel="noopener"><img src={rawUrl(cur)} alt={cur.name} /></a>
	{:else if cur.kind === 'pdf'}
		<iframe class="card pdf" src={rawUrl(cur)} title={cur.name}></iframe>
	{:else if cur.kind === 'video'}
		<!-- svelte-ignore a11y_media_has_caption -->
		<video class="media card" src={rawUrl(cur)} controls playsinline preload="metadata"></video>
	{:else if cur.kind === 'audio'}
		<div class="card audio">
			<Icon name="music" size={28} />
			<audio src={rawUrl(cur)} controls preload="metadata"></audio>
		</div>
	{:else}
		<div class="card none">
			<Icon name="file" size={30} stroke={1.6} />
			<strong>{cur.kind === 'markdown' || cur.kind === 'text' ? 'Es demasiado grande para abrirlo aquí' : 'Este no se puede ver en el navegador'}</strong>
			<p class="small muted">Descárgalo, o pídele a Claude que haga algo con él: su ruta es <code>{claudePath(cur.path)}</code>.</p>
			<a class="btn btn-dark" href={rawUrl(cur, true)} download={cur.name}><Icon name="download" size={16} />Descargar</a>
		</div>
	{/if}
</div>

{#if prompt}<Prompt spec={prompt} close={() => (prompt = null)} />{/if}

<style>
	.top {
		display: flex;
		align-items: flex-end;
		justify-content: space-between;
		gap: 16px;
		margin: 6px 0 16px;
	}
	.t {
		min-width: 0;
	}
	h1 {
		margin: 0;
		font-size: 40px;
		line-height: 1.05;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.sub {
		margin: 6px 0 0;
		color: var(--muted);
		font-size: 14px;
	}
	.acts {
		display: flex;
		gap: 8px;
		flex: none;
	}
	.acts .btn {
		gap: 8px;
	}
	.wrap {
		position: relative;
	}
	.menu {
		position: absolute;
		right: 0;
		top: calc(100% + 6px);
		z-index: 30;
		min-width: 240px;
		padding: 6px;
		border-radius: 14px;
		background: var(--card);
		border: 1px solid var(--line);
		box-shadow: var(--shadow-pop);
		display: grid;
	}
	.menu button {
		display: flex;
		align-items: center;
		gap: 10px;
		border: 0;
		background: transparent;
		color: var(--ink);
		font: inherit;
		font-size: 14px;
		text-align: left;
		padding: 9px 10px;
		border-radius: 9px;
		cursor: pointer;
	}
	.menu button:hover {
		background: var(--chip);
	}
	.menu .danger {
		color: var(--danger-ink);
	}
	.media {
		display: block;
		padding: 0;
		overflow: hidden;
		max-width: 100%;
		background: var(--hero);
	}
	.img {
		display: grid;
		place-items: center;
		min-height: 240px;
	}
	.img img {
		display: block;
		max-width: 100%;
		max-height: calc(100dvh - 240px);
		object-fit: contain;
	}
	video.media {
		width: 100%;
		max-height: calc(100dvh - 240px);
	}
	.pdf {
		display: block;
		width: 100%;
		height: calc(100dvh - 230px);
		min-height: 480px;
		padding: 0;
		border: 0;
	}
	.audio {
		display: flex;
		align-items: center;
		gap: 16px;
		padding: 22px;
		color: var(--muted);
	}
	.audio audio {
		flex: 1;
	}
	.none {
		display: grid;
		justify-items: center;
		text-align: center;
		gap: 8px;
		padding: 48px 20px;
		color: var(--muted);
	}
	.none strong {
		color: var(--ink);
	}
	.none p {
		margin: 0 0 8px;
	}
	@media (max-width: 720px) {
		.top {
			flex-direction: column;
			align-items: stretch;
		}
		h1 {
			font-size: 30px;
			white-space: normal;
			overflow-wrap: anywhere;
		}
		.acts .btn:not(.btn-icon) {
			flex: 1;
		}
	}
</style>
