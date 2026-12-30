<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	// Fecha siempre en dd/mm/aaaa, aunque el navegador esté en inglés. Se escribe a mano (las
	// barras salen solas) o con el calendario del sistema. value sigue siendo aaaa-mm-dd.
	import { untrack } from 'svelte';
	import type { HTMLInputAttributes } from 'svelte/elements';
	import Icon from './Icon.svelte';
	import { isoToDmy, maskDate, parseDate, shiftIso } from '#lib/datefield.ts';

	type Props = Omit<HTMLInputAttributes, 'value' | 'type' | 'min' | 'max' | 'oninput' | 'onchange' | 'class'> & {
		value?: string;
		min?: string;
		max?: string;
		class?: string;
		oninput?: () => void;
		onchange?: () => void;
	};
	let { value = $bindable(''), min = '', max = '', class: cls = 'input', oninput, onchange, disabled = false, ...rest }: Props = $props();

	let el = $state<HTMLInputElement>();
	let native = $state<HTMLInputElement>();
	let text = $state(untrack(() => isoToDmy(value)));
	let committed = untrack(() => value);

	// Si el valor cambia desde fuera (un botón «Mañana», abrir otro evento…), se refleja aquí
	$effect(() => {
		const v = value ?? '';
		untrack(() => {
			if ((parseDate(text) ?? '') !== v) {
				text = isoToDmy(v);
				el?.setCustomValidity('');
				committed = v;
			}
		});
	});

	function problem(iso: string | null): string {
		if (!text.trim()) return '';
		if (!iso) return 'Escribe la fecha como dd/mm/aaaa';
		if (min && iso < min) return `Tiene que ser el ${isoToDmy(min)} o después`;
		if (max && iso > max) return `Tiene que ser el ${isoToDmy(max)} o antes`;
		return '';
	}

	function commit(final: boolean) {
		const iso = parseDate(text);
		const msg = problem(iso);
		el?.setCustomValidity(msg);
		const next = iso && !msg ? iso : '';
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
		const masked = maskDate(e.currentTarget.value, deleting);
		if (masked !== e.currentTarget.value) e.currentTarget.value = masked;
		text = masked;
		// A medio escribir («16/10/20») no se toca el valor: solo se marca como no válido
		const iso = parseDate(text);
		if (iso || !text.trim()) commit(false);
		else el?.setCustomValidity(problem(iso));
	}

	// Al entrar se selecciona todo: lo que escribas sustituye a lo que había
	function onFocus(e: FocusEvent & { currentTarget: HTMLInputElement }) {
		const t = e.currentTarget;
		setTimeout(() => document.activeElement === t && t.select(), 0);
	}

	function onBlur() {
		const iso = parseDate(text);
		if (iso) text = isoToDmy(iso); // «1/5/26» → «01/05/2026»
		commit(true);
	}

	// ↑ ↓ cambian de día, como en los campos nativos
	function onKey(e: KeyboardEvent) {
		if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
		e.preventDefault();
		const base = parseDate(text) ?? new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' });
		let next = shiftIso(base, e.key === 'ArrowUp' ? 1 : -1);
		if (min && next < min) next = min;
		if (max && next > max) next = max;
		text = isoToDmy(next);
		commit(true);
	}

	function openPicker() {
		try {
			native?.showPicker();
		} catch {
			/* iOS lo abre solo al tocarlo; otros navegadores no lo tienen */
		}
	}

	function onPick(e: Event & { currentTarget: HTMLInputElement }) {
		if (!e.currentTarget.value) return;
		text = isoToDmy(e.currentTarget.value);
		commit(true);
		el?.focus();
	}
</script>

<span class="df">
	<input
		{...rest}
		bind:this={el}
		class="{cls} fmt-field"
		type="text"
		inputmode="numeric"
		autocomplete="off"
		placeholder="dd/mm/aaaa"
		maxlength="10"
		size="10"
		value={text}
		{disabled}
		oninput={onInput}
		onfocus={onFocus}
		onblur={onBlur}
		onkeydown={onKey}
	/>
	<span class="pick" class:off={disabled} aria-hidden="true">
		<Icon name="calendar" size={16} />
		<input
			bind:this={native}
			type="date"
			tabindex="-1"
			value={value || ''}
			min={min || undefined}
			max={max || undefined}
			{disabled}
			onclick={openPicker}
			onchange={onPick}
		/>
	</span>
</span>

<style>
	.df {
		position: relative;
		display: block;
		min-width: 0;
	}
	.df > input {
		padding-right: 40px;
		font-variant-numeric: tabular-nums;
	}
	.pick {
		position: absolute;
		top: 50%;
		right: 6px;
		width: 32px;
		height: 32px;
		transform: translateY(-50%);
		display: grid;
		place-items: center;
		border-radius: 9px;
		color: currentColor;
		opacity: 0.55;
	}
	.pick:hover {
		opacity: 0.9;
		background: var(--chip);
	}
	.pick.off {
		opacity: 0.25;
		pointer-events: none;
	}
	/* El calendario nativo, invisible encima del icono: al tocarlo se abre el del sistema */
	.pick input {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		margin: 0;
		padding: 0;
		border: 0;
		opacity: 0;
		cursor: pointer;
		font-size: 16px;
	}
	.pick input::-webkit-calendar-picker-indicator {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		cursor: pointer;
	}
</style>
