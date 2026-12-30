<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	import Icon from './Icon.svelte';
	import type { NewsItem } from '#lib/server/integrations/news.ts';
	import { timeAgo } from '#lib/time.ts';

	let { items, compact = false }: { items: NewsItem[]; compact?: boolean } = $props();
</script>

<ul class="news" class:compact>
	{#each items as n (n.id)}
		<li>
			<a href={n.link} target="_blank" rel="noopener noreferrer">
				<span class="tag" class:ciber={n.category === 'ciber'}>{n.source}</span>
				<span class="title" translate="no">{n.title}</span>
				<span class="ago mono">{n.date ? timeAgo(n.date) : ''}</span>
				<Icon name="external" size={16} class="ext" />
			</a>
		</li>
	{/each}
</ul>

<style>
	.news {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	li + li {
		border-top: 1px solid var(--line-soft);
	}
	a {
		display: flex;
		align-items: center;
		gap: 16px;
		padding: 14px 0;
		text-decoration: none;
		color: var(--ink);
	}
	a:hover .title {
		text-decoration: underline;
		text-underline-offset: 3px;
		text-decoration-color: var(--line);
	}
	.tag {
		font-size: 12px;
		font-weight: 600;
		border-radius: 8px;
		padding: 5px 9px;
		white-space: nowrap;
		width: 132px;
		text-align: center;
		background: var(--chip);
		color: var(--ink);
		overflow: hidden;
		text-overflow: ellipsis;
		flex-shrink: 0;
	}
	.tag.ciber {
		background: var(--hero);
		color: var(--accent);
	}
	.title {
		flex: 1;
		font-size: 15px;
		line-height: 1.4;
		min-width: 0;
	}
	.ago {
		font-size: 12px;
		color: var(--muted);
		white-space: nowrap;
	}
	a :global(.ext) {
		color: var(--muted);
		flex-shrink: 0;
	}
	@media (max-width: 720px) {
		a {
			display: grid;
			grid-template-columns: auto 1fr;
			grid-template-areas: 'tag ago' 'title title';
			gap: 6px 10px;
			padding: 12px 0;
		}
		.tag {
			grid-area: tag;
			width: auto;
			justify-self: start;
			padding: 2px 7px;
			border-radius: 6px;
		}
		.ago {
			grid-area: ago;
			justify-self: end;
		}
		.title {
			grid-area: title;
			font-size: 14px;
		}
		a :global(.ext) {
			display: none;
		}
	}
</style>
