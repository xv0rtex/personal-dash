<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	import { ui } from '#lib/ui.svelte.ts';
	import Icon from './Icon.svelte';
</script>

<div class="toasts" aria-live="polite">
	{#each ui.toasts as t (t.id)}
		<div class="toast" class:error={t.kind === 'error'}>
			<Icon name={t.kind === 'error' ? 'warning' : 'check'} size={16} />
			<span>{t.text}</span>
		</div>
	{/each}
</div>

<style>
	.toasts {
		position: fixed;
		left: 50%;
		bottom: calc(24px + env(safe-area-inset-bottom));
		transform: translateX(-50%);
		display: flex;
		flex-direction: column;
		gap: 8px;
		z-index: 100;
		width: min(420px, calc(100vw - 32px));
		pointer-events: none;
	}
	.toast {
		display: flex;
		align-items: center;
		gap: 10px;
		background: var(--hero);
		color: var(--hero-ink);
		border-radius: 16px;
		padding: 12px 16px;
		font-size: 14px;
		box-shadow: var(--shadow-pop);
		animation: up 0.25s cubic-bezier(0.2, 0.9, 0.3, 1.2);
	}
	.toast :global(svg) {
		color: var(--accent);
		flex-shrink: 0;
	}
	.toast.error :global(svg) {
		color: #ff8a70;
	}
	@media (max-width: 899px) {
		.toasts {
			bottom: calc(108px + env(safe-area-inset-bottom));
		}
	}
	@keyframes up {
		from {
			opacity: 0;
			transform: translateY(12px) scale(0.98);
		}
	}
</style>
