<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	// Hora siempre en 24 h (HH:MM), aunque el navegador esté en inglés y los campos nativos
	// salgan con AM/PM. Los dos puntos salen solos; «9» o «930» valen y se completan al salir.
	import { untrack } from 'svelte';
	import type { HTMLInputAttributes } from 'svelte/elements';
	import { maskTime, parseTime, shiftTime } from '#lib/datefield.ts';

	type Props = Omit<HTMLInputAttributes, 'value' | 'type' | 'oninput' | 'onchange' | 'class'> & {
		value?: string;
		class?: string;
		/** Minutos que suman ↑ y ↓ */
		step?: number;
		oninput?: () => void;
		onchange?: () => void;
	};
	let { value = $bindable(''), class: cls = 'input', step = 5, oninput, onchange, ...rest }: Props = $props();

	let el = $state<HTMLInputElement>();
	let text = $state(untrack(() => value ?? ''));
	let committed = untrack(() => value);

	$effect(() => {
		const v = value ?? '';
		untrack(() => {
			if ((parseTime(text) ?? '') !== v) {
				text = v;
				el?.setCustomValidity('');
				committed = v;
			}
		});
	});

	function commit(final: boolean) {
		const t = parseTime(text);
		el?.setCustomValidity(text.trim() && !t ? 'Escribe la hora como HH:MM (de 00:00 a 23:59)' : '');
		const next = t ?? '';
		if (next !== value) {
			value = next;
			oninput?.();
		}
		if (final && value !== committed) {
			committed = value;
			onchange?.();
		}
	}

	function onInput(e: Event & { currentTarget: HTMLInputElement }) {
		const deleting = (e as unknown as InputEvent).inputType?.startsWith('delete') ?? false;
		const masked = maskTime(e.currentTarget.value, deleting);
		if (masked !== e.currentTarget.value) e.currentTarget.value = masked;
		text = masked;
		// Mientras escribes «17:3» aún no hay hora: no se toca el valor hasta que esté completa
		if (parseTime(text) || !text.trim()) commit(false);
		else el?.setCustomValidity('Escribe la hora como HH:MM (de 00:00 a 23:59)');
	}

	// Al entrar se selecciona todo: lo que escribas sustituye a lo que había
	function onFocus(e: FocusEvent & { currentTarget: HTMLInputElement }) {
		const t = e.currentTarget;
		setTimeout(() => document.activeElement === t && t.select(), 0);
	}

	function onBlur() {
		const t = parseTime(text);
		if (t) text = t; // «9» → «09:00»
		commit(true);
	}

	function onKey(e: KeyboardEvent) {
		if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
		e.preventDefault();
		const base = parseTime(text) ?? '09:00';
		const s = e.key === 'ArrowUp' ? step : -step;
		// Redondea al múltiplo del paso: 09:07 ↑ → 09:10
		const [h, m] = base.split(':').map(Number);
		const off = (h * 60 + m) % step;
		text = shiftTime(base, off ? (s > 0 ? step - off : -off) : s);
		commit(true);
	}
</script>

<input
	{...rest}
	bind:this={el}
	class="{cls} fmt-field tf"
	type="text"
	inputmode="numeric"
	autocomplete="off"
	placeholder="HH:MM"
	maxlength="5"
	size="5"
	value={text}
	oninput={onInput}
	onfocus={onFocus}
	onblur={onBlur}
	onkeydown={onKey}
/>

<style>
	.tf {
		font-variant-numeric: tabular-nums;
	}
</style>
