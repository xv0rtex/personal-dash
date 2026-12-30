<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	import Browser from '../Browser.svelte';
	import Viewer from '../Viewer.svelte';
	import Crumbs from '../Crumbs.svelte';
	import UploadsPanel from '../UploadsPanel.svelte';

	let { data } = $props();
</script>

<svelte:head><title>{data.file ? data.file.name : data.dir?.path ? data.dir.name : 'Archivos'} · dash.</title></svelte:head>

{#if data.missing}
	<div class="head"><h1 class="serif">Archivos</h1></div>
	<div class="card empty">
		<strong>No encuentro la carpeta</strong>
		<p class="small muted">
			Archivos enseña la carpeta Dash (<code>{data.missing}</code>), la misma que se sincroniza con tu Mac. En el <code>docker-compose.yml</code>, el servicio
			<code>vida</code> tiene que montar el volumen <code>dash-sync:/sync</code>. Si quieres otra carpeta, pon <code>FILES_DIR</code> en el <code>.env</code>.
		</p>
	</div>
{:else if data.file}
	{#key data.file.path}
		<Crumbs path={data.file.path} />
		<Viewer file={data.file} text={data.text} />
	{/key}
{:else if data.dir}
	<Browser dir={data.dir} entries={data.entries} />
{/if}

<UploadsPanel />

<style>
	.head h1 {
		margin: 0;
		font-size: 52px;
		line-height: 1;
	}
	.empty {
		margin-top: 20px;
		padding: 22px;
		display: grid;
		gap: 6px;
	}
	.empty p {
		margin: 0;
	}
</style>
