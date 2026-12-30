<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	// El foco en marcha: cuánto queda, diez minutos más o terminar ya
	import { onMount } from 'svelte';
	import { invalidateAll } from '$app/navigation';
	import { api } from '#lib/api.ts';
	import { ui } from '#lib/ui.svelte.ts';
	import { formatDuration, hhmm } from '#lib/time.ts';
	import type { FocusView } from '#lib/server/focus.ts';

	let { focus }: { focus: FocusView } = $props();
	const a = $derived(focus.active!);
	let busy = $state(false);

	// La hora manda la del servidor, por si el reloj de este dispositivo va mal
	const skew = $derived(focus.now - Date.now());
	let client = $state(Date.now());
	const now = $derived(client + skew);
	const left = $derived(Math.max(0, Math.ceil((a.ends - now) / 1000)));
	const clock = $derived.by(() => {
		const [h, m, s] = [Math.floor(left / 3600), Math.floor(left / 60) % 60, left % 60];
		const p = (n: number) => String(n).padStart(2, '0');
		return h ? `${h}:${p(m)}:${p(s)}` : `${m}:${p(s)}`;
	});
	const part = $derived(Math.min(100, ((now - a.started) / (a.ends - a.started)) * 100));

	onMount(() => {
		let asked = 0;
		const iv = setInterval(() => {
			client = Date.now();
			// Al llegar a cero, el servidor lo cierra: se pregunta hasta que conste
			if (!left && Date.now() - asked > 3000) {
				asked = Date.now();
				invalidateAll();
			}
		}, 1000);
		return () => clearInterval(iv);
	});

	async function act(method: 'PATCH' | 'DELETE') {
		busy = true;
		try {
			const r = await api<{ minutes?: number }>('/api/focus', { method, body: {} });
			if (method === 'DELETE') ui.toast(r.minutes ? `Apuntado: ${formatDuration(r.minutes)}` : 'Menos de un minuto: no se apunta');
		} catch (e) {
			ui.error(e);
		} finally {
			await invalidateAll();
			busy = false;
		}
	}
</script>

<section class="card-accent now" aria-label="Foco en marcha">
	<div class="txt">
		<span class="small">Foco hasta las {hhmm(new Date(a.ends))}</span>
		<span class="serif what" translate="no">{a.label}</span>
	</div>
	<span class="clock" role="timer" aria-label="Tiempo que queda">{clock}</span>
	<div class="act">
		{#if a.more}<button class="btn soft" onclick={() => act('PATCH')} disabled={busy}>+10 min</button>{/if}
		<button class="btn dark" onclick={() => act('DELETE')} disabled={busy}>Terminar</button>
	</div>
	<div class="bar" aria-hidden="true"><i style="width: {part}%"></i></div>
</section>

<style>
	.now {
		position: relative;
		overflow: hidden;
		display: flex;
		align-items: center;
		gap: 12px 32px;
		padding-bottom: 30px;
	}
	.txt {
		flex: 1;
		min-width: 0;
		display: grid;
		gap: 2px;
	}
	.what {
		font-size: 34px;
		line-height: 1.1;
		overflow-wrap: anywhere;
	}
	.clock {
		font-size: 52px;
		line-height: 1;
		font-weight: 500;
		font-variant-numeric: tabular-nums;
		letter-spacing: -0.03em;
	}
	.act {
		display: flex;
		gap: 8px;
	}
	.btn {
		border-color: transparent;
	}
	.soft {
		background: rgb(21 22 26 / 0.1);
		color: var(--on-accent);
	}
	.dark {
		background: #15161a;
		color: #f3f2ee;
	}
	.bar {
		position: absolute;
		inset: auto 0 0;
		height: 6px;
		background: rgb(21 22 26 / 0.12);
	}
	.bar i {
		display: block;
		height: 100%;
		background: #15161a;
		transition: width 1s linear;
	}
	@media (prefers-reduced-motion: reduce) {
		.bar i {
			transition: none;
		}
	}
	@media (max-width: 899px) {
		.now {
			flex-wrap: wrap;
			gap: 12px;
			padding: 20px 20px 26px;
			border-radius: 26px;
		}
		.txt {
			flex-basis: 100%;
		}
		.what {
			font-size: 30px;
		}
		.clock {
			flex: 1;
			font-size: 44px;
		}
		.btn {
			padding: 0 14px;
		}
	}
</style>
