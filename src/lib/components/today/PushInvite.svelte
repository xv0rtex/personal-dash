<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	// Invitación a activar las notificaciones en este dispositivo (sale hasta que las activas o la cierras)
	import { onMount } from 'svelte';
	import Icon from '#lib/components/Icon.svelte';
	import { pushState, subscribePush } from '#lib/push-client.ts';
	import { ui } from '#lib/ui.svelte.ts';

	let { publicKey }: { publicKey: string } = $props();
	const KEY = 'push-invite-closed';
	let show = $state(false);
	let busy = $state(false);

	onMount(async () => {
		try {
			if (localStorage.getItem(KEY)) return;
		} catch {
			/* sin almacenamiento: se enseña igual */
		}
		show = (await pushState(undefined, publicKey)).state === 'off';
	});
	function close() {
		show = false;
		try {
			localStorage.setItem(KEY, '1');
		} catch {
			/* da igual */
		}
	}
	async function enable() {
		busy = true;
		try {
			const s = await subscribePush(publicKey);
			if (s === 'on') ui.toast('Notificaciones activadas en este dispositivo');
			show = s === 'off';
		} catch (e) {
			ui.error(e);
		} finally {
			busy = false;
		}
	}
</script>

{#if show}
	<div class="s12 invite">
		<section class="card" aria-label="Activar notificaciones">
			<span class="ic"><Icon name="bell" size={18} /></span>
			<p><b>¿Te aviso en este dispositivo?</b> <span class="muted">Recordatorios, entregas y cuándo salir, sin pasar por Telegram.</span></p>
			<div class="act">
				<button class="btn btn-ghost btn-sm" onclick={close}>Ahora no</button>
				<button class="btn btn-dark btn-sm" onclick={enable} disabled={busy}>{busy ? 'Activando…' : 'Activar'}</button>
			</div>
		</section>
	</div>
{/if}

<style>
	.invite {
		grid-column: 1 / -1;
	}
	section {
		display: flex;
		align-items: center;
		gap: 14px;
		padding-block: 16px;
	}
	.ic {
		display: grid;
		place-items: center;
		width: 40px;
		height: 40px;
		border-radius: 12px;
		background: var(--line-soft);
		flex-shrink: 0;
	}
	p {
		margin: 0;
		flex: 1;
		line-height: 1.45;
	}
	.act {
		display: flex;
		gap: 8px;
	}
	@media (max-width: 899px) {
		.invite {
			order: 1;
		}
		section {
			flex-wrap: wrap;
		}
		p {
			flex: 1 1 60%;
		}
		.act {
			width: 100%;
			justify-content: flex-end;
		}
	}
</style>
