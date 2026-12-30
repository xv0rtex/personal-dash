<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { page } from '$app/state';
	import Icon from '#lib/components/Icon.svelte';
	import TimeChart from '#lib/components/TimeChart.svelte';
	import { api } from '#lib/api.ts';
	import { localToDate } from '#lib/time.ts';
	import { ui } from '#lib/ui.svelte.ts';

	let { data } = $props();

	let ideas = $state<string[]>([]);
	let fresh = $state('');
	$effect(() => {
		ideas = [...data.settings.ideas];
	});
	async function save(patch: Record<string, unknown>, msg = 'Guardado') {
		try {
			await api('/api/freno', { method: 'PUT', body: patch });
			ui.toast(msg);
		} catch (e) {
			ui.error(e);
		}
		await invalidateAll();
	}
	function add(e: SubmitEvent) {
		e.preventDefault();
		const v = fresh.trim();
		if (!v) return;
		fresh = '';
		save({ ideas: [...ideas, v] }, 'Idea añadida');
	}

	// La cabecera entera, lista para pegar en el atajo. Solo se enseña esta vez.
	let bearer = $state('');
	let creating = $state(false);
	async function createKey() {
		creating = true;
		try {
			const r = await api<{ token: string }>('/api/tokens', { body: { name: 'iPhone – Freno al scroll', scopes: ['freno'] } });
			bearer = `Bearer ${r.token}`;
			await invalidateAll();
		} catch (e) {
			ui.error(e);
		} finally {
			creating = false;
		}
	}
	async function copy(text: string) {
		try {
			await navigator.clipboard.writeText(text);
			ui.toast('Copiado');
		} catch {
			ui.toast('No he podido copiarlo: selecciónalo y cópialo a mano', 'error');
		}
	}

	const url = $derived(`${data.origin}/api/v1/freno`);
	const one = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1 });
	const dayFmt = new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Europe/Madrid' });
	const tickFmt = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', timeZone: 'Europe/Madrid' });
	const count = (n: number) => (Number.isInteger(n) ? String(n) : '');
</script>

<svelte:head><title>Freno al scroll · Ajustes</title></svelte:head>

<div class="page-head">
	<div>
		<h1>Freno al scroll</h1>
		<p>Al abrir Instagram, el iPhone te propone otra cosa antes de seguir: algo concreto que tienes pendiente. Tú decides si entras, y aquí ves si cada vez entras menos.</p>
	</div>
</div>

{#each data.stats as s (s.app)}
	<section class="card" aria-label={s.name}>
		<div class="card-head"><h2 class="card-title" translate="no">{s.name}</h2></div>
		<div class="nums">
			<div><span class="serif big">{s.today.n}</span><span class="tiny muted">hoy</span></div>
			{#if s.week !== null}<div><span class="serif big">{one.format(s.week)}</span><span class="tiny muted">al día, última semana</span></div>{/if}
			{#if s.before !== null}<div><span class="serif big dim">{one.format(s.before)}</span><span class="tiny muted">al día, la anterior</span></div>{/if}
			{#if s.asked}<div><span class="serif big">{s.left}<small>de {s.asked}</small></span><span class="tiny muted">veces que has salido</span></div>{/if}
		</div>
		<TimeChart
			kind="bar"
			zero
			H={180}
			step={86_400_000}
			points={s.days.map((d) => ({ t: localToDate(d.date, '12:00').getTime(), v: d.n }))}
			label={`Veces que has abierto ${s.name} cada día`}
			format={count}
			when={(t) => dayFmt.format(t)}
			tick={(t) => tickFmt.format(t)}
		/>
	</section>
{:else}
	<section class="card">
		<h2 class="card-title">Falta el atajo</h2>
		<p class="small muted">Todavía no ha llegado ninguna apertura. Monta el atajo con los pasos de abajo y abre Instagram: aparecerá aquí.</p>
	</section>
{/each}

<section class="card">
	<h2 class="card-title">Cómo te frena</h2>
	<label class="line">
		<input type="checkbox" class="check" checked={data.settings.ask} onchange={(e) => save({ ask: e.currentTarget.checked }, e.currentTarget.checked ? 'Te preguntará al abrir' : 'Solo cuenta, sin preguntar')} />
		<span>Preguntarme al abrir <span class="small muted">(si lo quitas, solo cuenta)</span></span>
	</label>
	{#if data.settings.ask}
		<div class="group">
			<span class="small muted" id="fr-g">Si eliges seguir, no vuelve a preguntar en</span>
			<div class="row" role="radiogroup" aria-labelledby="fr-g">
				{#each data.graces as g (g)}
					<button class="pill" class:active={data.settings.grace === g} role="radio" aria-checked={data.settings.grace === g} onclick={() => save({ grace: g })}>{g} min</button>
				{/each}
			</div>
		</div>
	{/if}
</section>

<section class="card">
	<div class="group">
		<h2 class="card-title">Qué te propone</h2>
		<p class="small muted">Una sola cosa cada vez, sacada de lo que tienes: el entreno de hoy, los hábitos que te faltan, los recordatorios que vencen, el siguiente paso de tus proyectos y tus ideas. A partir de las 23:00, a dormir.</p>
	</div>
	<div class="say">
		<span class="tiny muted">Si abrieras Instagram ahora, te diría</span>
		<p translate="no">{data.preview}</p>
	</div>
	<div class="group">
		<h3>Tus ideas</h3>
	</div>
	<ul>
		{#each ideas as idea, i (idea)}
			<li>
				<span translate="no">{idea}</span>
				<button class="btn btn-ghost btn-icon" onclick={() => save({ ideas: ideas.filter((_, k) => k !== i) }, 'Idea quitada')} aria-label="Quitar {idea}"><Icon name="close" size={16} /></button>
			</li>
		{:else}
			<li class="small muted">Ninguna todavía. Cuanto más concreta, mejor: el libro que estás leyendo, la peli que quieres ver.</li>
		{/each}
	</ul>
	<form class="add" onsubmit={add}>
		<input class="input" bind:value={fresh} maxlength="80" placeholder="Tocar la guitarra un rato" aria-label="Nueva idea" />
		<button class="btn btn-soft" disabled={!fresh.trim()}><Icon name="plus" size={16} />Añadir</button>
	</form>
</section>

<section class="card" id="atajo">
	<div class="group">
		<h2 class="card-title">Montar el atajo en el iPhone</h2>
		<p class="small muted">Son dos: «Freno», que hace el trabajo, y uno muy corto por cada app que quieras frenar. Abre esta página en el iPhone para copiar y pegar.</p>
	</div>
	{#if page.data.features?.apps === false}
		<p class="small warn"><Icon name="warning" size={16} /><span>Enciende antes «Apps y tokens» en <a href="/ajustes/funciones">Funciones</a>: el atajo entra por ahí.</span></p>
	{/if}

	<h3>1. La clave</h3>
	{#if bearer}
		<div class="copy"><code translate="no">{bearer}</code><button class="btn btn-dark btn-sm" onclick={() => copy(bearer)}><Icon name="copy" size={14} />Copiar</button></div>
		<p class="small muted">Solo se enseña esta vez. Si la pierdes, crea otra y revoca esta en <a href="/ajustes/apps">Apps y tokens</a>.</p>
	{:else}
		<div class="row">
			<button class="btn {data.hasToken ? 'btn-soft' : 'btn-dark'}" onclick={createKey} disabled={creating}><Icon name="key" size={16} />{data.hasToken ? 'Crear otra clave' : 'Crear la clave'}</button>
			{#if data.hasToken}<span class="small muted">Ya tienes una creada.</span>{/if}
		</div>
	{/if}

	<h3>2. El atajo «Freno»</h3>
	<div class="copy"><code translate="no">{url}</code><button class="btn btn-soft btn-sm" onclick={() => copy(url)}><Icon name="copy" size={14} />Copiar</button></div>
	<ol>
		<li>En Atajos, crea un atajo nuevo y llámalo <b>Freno</b>.</li>
		<li>
			Añade <b>Obtener contenido de URL</b> y pega la dirección de arriba. Despliega sus opciones: método <b>POST</b>; en Cabeceras, <code>Authorization</code> con la clave; en Cuerpo, <b>JSON</b> con un campo de texto <code>app</code> cuyo valor sea la variable <b>Entrada del atajo</b>.
		</li>
		<li>Añade <b>Obtener valor del diccionario</b>, con la clave <code>preguntar</code>.</li>
		<li>Añade <b>Si</b>: <i>Valor del diccionario</i> · <i>tiene algún valor</i>. Lo que sigue va dentro del Si.</li>
		<li>Añade la acción del menú (busca «menú»). En el texto pon la variable <i>Valor del diccionario</i> y deja dos opciones: <b>Salir</b> y <b>Seguir</b>.</li>
		<li>Debajo de <b>Salir</b>: <b>Ir a la pantalla de inicio</b> y, detrás, una copia del <b>Obtener contenido de URL</b> del paso 2 con otro campo de texto, <code>respuesta</code>, que valga <code>dejo</code>.</li>
		<li>Debajo de <b>Seguir</b>: la misma copia, con <code>respuesta</code> = <code>sigo</code>. No pongas «Abrir app»: Instagram ya está abierto, y abrirlo otra vez es lo que provoca el bucle.</li>
	</ol>

	<h3>3. Que salte al abrir Instagram</h3>
	<ol>
		<li><b>Con iOS 27:</b> crea otro atajo, «Freno Instagram». Toca <b>Editar</b> › <b>Automatización</b> › <b>App</b>, elige Instagram y <b>Se abre</b>. Despliega el activador con su flecha y quita <b>Confirmar antes de ejecutar</b>.<br /><b>Con iOS 26 o anterior:</b> pestaña <b>Automatización</b> › <b>+</b> › <b>App</b>, elige Instagram y <b>Se abre</b>, y marca <b>Ejecutar inmediatamente</b>. Quita también el aviso al ejecutarse.</li>
		<li>Como única acción, <b>Ejecutar atajo</b> › <b>Freno</b>, y en <b>Entrada</b> escribe <code>instagram</code>.</li>
		<li>Abre Instagram. La primera vez pedirá permiso para conectarse al dashboard: elige <b>Permitir siempre</b>.</li>
	</ol>

	<h3>4. Para añadir YouTube</h3>
	<p class="small">Repite solo el paso 3 con YouTube y escribe <code>youtube</code> en la entrada. También valen <code>tiktok</code>, <code>x</code> y <code>reddit</code>.</p>
</section>

<style>
	section {
		display: flex;
		flex-direction: column;
		gap: 16px;
	}
	.card-head,
	.card-title,
	h3,
	p {
		margin: 0;
	}
	h3 {
		font-size: 14px;
		font-weight: 600;
		padding-top: 4px;
	}
	p {
		line-height: 1.5;
	}
	a {
		color: var(--ink);
	}
	.group {
		display: grid;
		gap: 8px;
	}
	.nums {
		display: flex;
		flex-wrap: wrap;
		gap: 14px 32px;
	}
	.nums div {
		display: flex;
		flex-direction: column;
		gap: 4px;
	}
	.big {
		font-size: 44px;
		line-height: 1;
	}
	.big small {
		margin-left: 6px;
		font-size: 22px;
	}
	.say {
		display: grid;
		gap: 6px;
		border: 1px solid var(--line);
		border-radius: 18px;
		padding: 14px 16px;
	}
	.say p {
		font-size: 15px;
		white-space: pre-line;
		overflow-wrap: anywhere;
	}
	.dim {
		color: var(--muted);
	}
	.line {
		display: flex;
		align-items: center;
		gap: 12px;
		font-size: 14px;
		line-height: 1.45;
	}
	.row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px 12px;
	}
	ul {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	li {
		overflow-wrap: anywhere;
	}
	ul li {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		min-height: 48px;
		border-top: 1px solid var(--line-soft);
		font-size: 14px;
	}
	ul li:first-child {
		border-top: 0;
	}
	ul .btn-icon {
		flex: none;
		color: var(--muted);
	}
	.add {
		display: flex;
		gap: 8px;
	}
	.add .btn {
		flex: none;
	}
	ol {
		margin: 0;
		padding-left: 20px;
		display: grid;
		gap: 10px;
		font-size: 14px;
		line-height: 1.55;
	}
	code {
		font-family: var(--font-mono);
		font-size: 0.92em;
		background: var(--chip);
		padding: 1px 5px;
		border-radius: 5px;
	}
	.copy {
		display: flex;
		align-items: center;
		gap: 12px;
		border: 1px solid var(--line);
		border-radius: 16px;
		padding: 10px 10px 10px 14px;
	}
	.copy code {
		flex: 1;
		min-width: 0;
		overflow-wrap: anywhere;
		background: none;
		padding: 0;
		font-size: 13px;
		user-select: all;
	}
	.copy .btn {
		flex: none;
	}
	.warn {
		display: flex;
		gap: 10px;
		align-items: center;
		background: var(--chip);
		border-radius: 14px;
		padding: 12px 14px;
	}
</style>
