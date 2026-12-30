<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts" module>
	export type PaperItem = {
		id: string;
		source: string;
		category: string;
		title: string;
		link: string;
		date: string | null;
		snippet?: string;
		img: string | null;
	};
</script>

<script lang="ts">
	// La pestaña Noticias como la portada de un periódico: cabecera, noticia principal con su foto,
	// columna lateral, fila de noticias con foto y «Breves» en columnas.
	import { timeAgo } from '#lib/time.ts';

	let { items, total }: { items: PaperItem[]; total: number } = $props();

	// Las fotos que no cargan se quitan (y la noticia se queda como texto)
	let broken = $state<Record<string, boolean>>({});
	const hasImg = (n: PaperItem) => !!n.img && !broken[n.id];
	// Con un listener (no `onerror=`: en el HTML del servidor sería un handler inline y la CSP lo bloquea)
	const drop = (id: string) => (img: HTMLImageElement) => {
		const fail = () => (broken[id] = true);
		if (img.complete && img.naturalWidth === 0) fail();
		img.addEventListener('error', fail);
		return () => img.removeEventListener('error', fail);
	};

	const lead = $derived(items.find(hasImg) ?? items[0] ?? null);
	const rest = $derived(items.filter((n) => n !== lead));
	const side = $derived(rest.slice(0, 3));
	const row = $derived(rest.slice(3).filter(hasImg).slice(0, 6));
	const briefs = $derived(rest.filter((n) => !side.includes(n) && !row.includes(n)).slice(0, 30));

	const today = new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Madrid' }).format(new Date());
	const hour = new Intl.DateTimeFormat('es-ES', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' }).format(new Date());
	const ago = (n: PaperItem) => (n.date ? timeAgo(n.date) : '');
	/** Entradilla limpia, cortada por una frase o una palabra */
	const dek = (n: PaperItem, max: number) => {
		const s = (n.snippet ?? '').replace(/\s*\[[^\]]*\]\s*$/, '').replace(/\s+(Leer más|Seguir leyendo|Continue reading)\b.*$/, '').trim();
		if (!s || s.toLowerCase().startsWith(n.title.toLowerCase().slice(0, 40))) return '';
		if (s.length <= max) return s;
		const cut = s.slice(0, max);
		const dot = cut.lastIndexOf('. ');
		return dot > max * 0.5 ? cut.slice(0, dot + 1) : `${cut.slice(0, cut.lastIndexOf(' ')).replace(/[,;:]$/, '')}…`;
	};
</script>

<article class="paper">
	<header class="mast">
		<div class="strip">
			<span class="cap">{today}</span>
			<span class="cap">Edición de las {hour} · {total} titulares</span>
		</div>
		<h2 class="name">Noticias</h2>
		<div class="rule"></div>
	</header>

	{#if !lead}
		<p class="empty">Sin titulares.</p>
	{:else}
		<div class="front">
			<a class="lead" href={lead.link} target="_blank" rel="noopener noreferrer">
				{#if hasImg(lead)}
					<figure class="ph ph-lead">
						<img src={lead.img} alt="" loading="eager" referrerpolicy="no-referrer" {@attach drop(lead.id)} />
					</figure>
				{/if}
				<span class="kicker" class:ciber={lead.category === 'ciber'}>{lead.source}</span>
				<h3 class="h-lead" translate="no">{lead.title}</h3>
				{#if dek(lead, 300)}<p class="dek" translate="no">{dek(lead, 300)}</p>{/if}
				<span class="meta">{ago(lead)}</span>
			</a>

			<aside class="side">
				{#each side as n, i (n.id)}
					<a class="sstory" href={n.link} target="_blank" rel="noopener noreferrer">
						{#if i === 0 && hasImg(n)}
							<figure class="ph ph-side">
								<img src={n.img} alt="" loading="lazy" referrerpolicy="no-referrer" {@attach drop(n.id)} />
							</figure>
						{/if}
						<span class="kicker" class:ciber={n.category === 'ciber'}>{n.source}</span>
						<h3 class="h-side" translate="no">{n.title}</h3>
						{#if dek(n, 150)}<p class="dek small" translate="no">{dek(n, 150)}</p>{/if}
						<span class="meta">{ago(n)}</span>
					</a>
				{/each}
			</aside>
		</div>

		{#if row.length}
			<div class="row" style:--cols={Math.min(row.length, 3)}>
				{#each row as n (n.id)}
					<a class="card-story" href={n.link} target="_blank" rel="noopener noreferrer">
						<figure class="ph ph-row">
							<img src={n.img} alt="" loading="lazy" referrerpolicy="no-referrer" {@attach drop(n.id)} />
						</figure>
						<span class="kicker" class:ciber={n.category === 'ciber'}>{n.source}</span>
						<h3 class="h-row" translate="no">{n.title}</h3>
						{#if dek(n, 170)}<p class="dek small" translate="no">{dek(n, 170)}</p>{/if}
						<span class="meta">{ago(n)}</span>
					</a>
				{/each}
			</div>
		{/if}

		{#if briefs.length}
			<section class="briefs">
				<h3 class="sec"><span>Breves</span></h3>
				<ul>
					{#each briefs as n (n.id)}
						<li>
							<a href={n.link} target="_blank" rel="noopener noreferrer">
								<span class="kicker" class:ciber={n.category === 'ciber'}>{n.source}</span>
								<span class="h-brief" translate="no">{n.title}</span>
								<span class="meta">{ago(n)}</span>
							</a>
						</li>
					{/each}
				</ul>
			</section>
		{/if}
	{/if}
</article>

<style>
	/* Papel: el fondo de las tarjetas con un toque cálido, y tinta del tema (vale en claro y en oscuro) */
	.paper {
		--paper: color-mix(in srgb, var(--card) 93%, #c9a464 7%);
		--rule: color-mix(in srgb, var(--ink) 70%, transparent);
		--hair: color-mix(in srgb, var(--ink) 18%, transparent);
		--body: 'Iowan Old Style', 'Palatino Linotype', Palatino, Georgia, serif;
		background: var(--paper);
		color: var(--ink);
		border-radius: var(--radius-xl, 28px);
		padding: 22px 30px 30px;
		box-shadow: inset 0 0 0 1px var(--hair);
	}
	a {
		color: inherit;
		text-decoration: none;
	}
	a:hover h3,
	a:hover .h-brief {
		text-decoration: underline;
		text-decoration-thickness: 1px;
		text-underline-offset: 3px;
	}

	/* ---- Cabecera ---- */
	.strip {
		display: flex;
		justify-content: space-between;
		gap: 12px;
		flex-wrap: wrap;
		padding-bottom: 8px;
		border-bottom: 1px solid var(--hair);
	}
	.cap {
		font-size: 11px;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--muted);
	}
	.cap:first-child::first-letter {
		text-transform: uppercase;
	}
	.name {
		font-family: var(--font-serif);
		font-weight: 400;
		font-size: clamp(54px, 8vw, 104px);
		line-height: 1;
		text-align: center;
		margin: 14px 0 10px;
		letter-spacing: -0.01em;
	}
	.rule {
		border-top: 3px solid var(--rule);
		border-bottom: 1px solid var(--rule);
		height: 3px;
		margin-bottom: 22px;
	}

	/* ---- Comunes ---- */
	.kicker {
		display: block;
		font-size: 11px;
		font-weight: 700;
		letter-spacing: 0.09em;
		text-transform: uppercase;
		margin-bottom: 6px;
		color: var(--muted);
	}
	/* Rojo de periódico que se lee en claro y en oscuro (mezclado con la tinta del tema) */
	.kicker.ciber {
		color: color-mix(in srgb, var(--ink) 45%, #c8312b);
	}
	h3 {
		font-family: var(--font-serif);
		font-weight: 400;
		margin: 0;
		overflow-wrap: anywhere;
	}
	.dek {
		font-family: var(--body);
		font-size: 16px;
		line-height: 1.5;
		margin: 10px 0 0;
		color: color-mix(in srgb, var(--ink) 82%, transparent);
	}
	.dek.small {
		font-size: 14px;
		line-height: 1.45;
		margin-top: 6px;
	}
	.meta {
		display: block;
		margin-top: 8px;
		font-size: 11.5px;
		color: var(--muted);
		font-variant-numeric: tabular-nums;
	}
	.ph {
		margin: 0 0 12px;
		overflow: hidden;
		background: var(--hair);
	}
	.ph img {
		display: block;
		width: 100%;
		height: 100%;
		object-fit: cover;
		filter: saturate(0.9) contrast(1.03);
		transition: transform 0.4s ease;
	}
	a:hover .ph img {
		transform: scale(1.02);
	}

	/* ---- Portada ---- */
	.front {
		display: grid;
		grid-template-columns: minmax(0, 2fr) minmax(0, 1fr);
		gap: 0 28px;
		padding-bottom: 24px;
		border-bottom: 1px solid var(--rule);
	}
	.lead {
		display: block;
		padding-right: 28px;
		border-right: 1px solid var(--hair);
	}
	.ph-lead {
		aspect-ratio: 16 / 9;
	}
	.h-lead {
		font-size: clamp(30px, 3.4vw, 46px);
		line-height: 1.05;
	}
	.side {
		display: flex;
		flex-direction: column;
	}
	.sstory {
		display: block;
		padding: 14px 0;
		border-top: 1px solid var(--hair);
	}
	.sstory:first-child {
		padding-top: 0;
		border-top: 0;
	}
	.ph-side {
		aspect-ratio: 3 / 2;
	}
	.h-side {
		font-size: 22px;
		line-height: 1.12;
	}

	/* ---- Fila con fotos ---- */
	.row {
		display: grid;
		grid-template-columns: repeat(var(--cols), minmax(0, 1fr));
		padding: 22px 0;
		border-bottom: 1px solid var(--rule);
	}
	.card-story {
		display: block;
		padding: 0 20px;
		border-left: 1px solid var(--hair);
	}
	.card-story:nth-child(3n + 1) {
		padding-left: 0;
		border-left: 0;
	}
	.card-story:nth-child(3n) {
		padding-right: 0;
	}
	.card-story:nth-child(n + 4) {
		margin-top: 22px;
		padding-top: 22px;
		border-top: 1px solid var(--hair);
	}
	.ph-row {
		aspect-ratio: 3 / 2;
	}
	.h-row {
		font-size: 21px;
		line-height: 1.12;
	}

	/* ---- Breves ---- */
	.briefs {
		padding-top: 18px;
	}
	.sec {
		font-family: var(--font-serif);
		font-size: 26px;
		display: flex;
		align-items: center;
		gap: 14px;
		margin-bottom: 14px;
	}
	.sec::after {
		content: '';
		flex: 1;
		border-top: 1px solid var(--hair);
	}
	.briefs ul {
		list-style: none;
		margin: 0;
		padding: 0;
		columns: 3;
		column-gap: 28px;
		column-rule: 1px solid var(--hair);
	}
	.briefs li {
		break-inside: avoid;
		padding: 0 0 12px;
		margin-bottom: 12px;
		border-bottom: 1px solid var(--hair);
	}
	.h-brief {
		display: block;
		font-family: var(--body);
		font-size: 15px;
		line-height: 1.35;
		overflow-wrap: anywhere;
	}
	.briefs .meta {
		margin-top: 4px;
	}
	.empty {
		color: var(--muted);
		text-align: center;
		padding: 30px 0;
	}

	@media (max-width: 1000px) {
		.briefs ul {
			columns: 2;
		}
	}
	@media (max-width: 760px) {
		.paper {
			padding: 16px 16px 22px;
			border-radius: 22px;
		}
		.strip {
			justify-content: center;
			text-align: center;
		}
		.rule {
			margin-bottom: 16px;
		}
		.front {
			grid-template-columns: minmax(0, 1fr);
		}
		.lead {
			padding: 0 0 18px;
			border-right: 0;
			border-bottom: 1px solid var(--hair);
			margin-bottom: 14px;
		}
		.sstory:first-child {
			padding-top: 4px;
		}
		.row {
			grid-template-columns: minmax(0, 1fr);
		}
		.card-story,
		.card-story:nth-child(n) {
			padding: 18px 0 0;
			margin: 18px 0 0;
			border-left: 0;
			border-top: 1px solid var(--hair);
		}
		.card-story:first-child {
			padding-top: 0;
			margin-top: 0;
			border-top: 0;
		}
		.briefs ul {
			columns: 1;
		}
	}
</style>
