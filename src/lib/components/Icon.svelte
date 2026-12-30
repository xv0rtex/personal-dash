<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts" module>
	const paths: Record<string, string> = {
		plus: 'M12 5v14M5 12h14',
		close: 'M6 6l12 12M18 6L6 18',
		check: 'M5 12l5 5L20 7',
		lock: 'M8 11V7a4 4 0 0 1 8 0v4M5 11h14v10H5z',
		eye: 'M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
		'eye-off': 'M3 3l18 18M10.6 5.1A9.8 9.8 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.2 4M6.6 6.6A17 17 0 0 0 2 12s3.6 7 10 7a9.6 9.6 0 0 0 5.4-1.6M9.9 9.9a3 3 0 0 0 4.2 4.2',
		sliders: 'M4 7h10M18 7h2M4 17h4M12 17h8M16 5v4M10 15v4',
		arrow: 'M5 12h14M13 6l6 6-6 6',
		'arrow-up': 'M12 19V5M5 12l7-7 7 7',
		external: 'M7 17L17 7M8 7h9v9',
		clip: 'M20.5 11.5l-8.2 8.2a5 5 0 0 1-7-7l8.5-8.5a3.3 3.3 0 0 1 4.7 4.7l-8.5 8.5a1.7 1.7 0 0 1-2.4-2.4l7.8-7.8',
		file: 'M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5',
		download: 'M12 4v11M7 10l5 5 5-5M5 20h14',
		back: 'M15 18l-6-6 6-6',
		next: 'M9 18l6-6-6-6',
		grid: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
		calendar: 'M3 5h18v16H3zM8 3v4M16 3v4M3 10h18',
		news: 'M4 5h13v14H6a2 2 0 0 1-2-2zM17 9h3v8a2 2 0 0 1-2 2M8 9h5M8 13h5',
		home: 'M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
		habit: 'M12 3a9 9 0 1 0 9 9M12 7v5l3 3M17 3l4 4-4 4',
		sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4',
		'cloud-sun': 'M8 3v1M3.5 7.5l.7.7M2 12h1M12.2 5.4l.7-.7M5.5 13a4 4 0 1 1 6.9-3.3M9 21h8a4 4 0 1 0-1-7.9A5 5 0 0 0 7 15a3 3 0 0 0 2 6z',
		cloud: 'M7 19h10a5 5 0 1 0-1.4-9.8A6 6 0 0 0 4 12a3.5 3.5 0 0 0 3 7z',
		fog: 'M4 10h16M4 14h16M6 18h12M7 6h10',
		rain: 'M7 15h10a5 5 0 1 0-1.4-9.8A6 6 0 0 0 4 8a3.5 3.5 0 0 0 3 7zM8 19l-1 2M12 19l-1 2M16 19l-1 2',
		snow: 'M7 15h10a5 5 0 1 0-1.4-9.8A6 6 0 0 0 4 8a3.5 3.5 0 0 0 3 7zM8 19h.01M12 20h.01M16 19h.01',
		storm: 'M7 15h10a5 5 0 1 0-1.4-9.8A6 6 0 0 0 4 8a3.5 3.5 0 0 0 3 7zM13 15l-2 4h3l-2 4',
		car: 'M5 17h14v-5l-2-5H7l-2 5zM5 12h14M7 17v2M17 17v2M8 14.5h.01M16 14.5h.01',
		train: 'M7 3h10a2 2 0 0 1 2 2v9a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3V5a2 2 0 0 1 2-2zM5 10h14M9 21l2-4M15 21l-2-4M9 13.5h.01M15 13.5h.01',
		walk: 'M13 4a1.5 1.5 0 1 0 0-.01M9 21l2.5-6.5L14 17v4M10 9.5L12.5 8l2.5 3 3 1.5M12.5 8l-1.5 6.5M8 12l1-3',
		moto: 'M5 17a3 3 0 1 0 0-.01M19 17a3 3 0 1 0 0-.01M8 17h5l3-6h-4M14 6h3l2 5',
		server: 'M4 4h16v6H4zM4 14h16v6H4zM8 7h.01M8 17h.01',
		bolt: 'M13 2L4 14h7l-1 8 9-12h-7z',
		trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
		edit: 'M4 20h4L19 9l-4-4L4 16zM14 6l4 4',
		undo: 'M9 14L4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3',
		warning: 'M12 9v4M12 17h.01M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z',
		key: 'M8 19a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM10.8 12.2L20 3M17 6l3 3M15 8l2 2',
		fingerprint: 'M12 11c0 3.5-1 6.5-2.5 9M15.5 12.5c0 2.8-.6 5.4-1.6 7.5M8.5 11a3.5 3.5 0 0 1 7 0M5.5 15.5c.6-1.4 1-3 1-4.5a5.5 5.5 0 0 1 11 0c0 1 0 2-.2 3M4 9a8.5 8.5 0 0 1 15.5-2.5',
		drag: 'M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01',
		refresh: 'M20 11a8 8 0 0 0-14.9-4M4 4v4h4M4 13a8 8 0 0 0 14.9 4M20 20v-4h-4',
		send: 'M12 19V5M5 12l7-7 7 7',
		logout: 'M15 4h4v16h-4M10 17l5-5-5-5M15 12H3',
		link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
		pin: 'M12 21s7-6.2 7-12a7 7 0 0 0-14 0c0 5.8 7 12 7 12zM12 11a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
		more: 'M5 12h.01M12 12h.01M19 12h.01',
		sparkle: 'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z',
		gift: 'M3 9h18v4H3zM5 13v8h14v-8M12 9v12M12 9c-1.5-3-5-4-5.5-1.8C6 9 9.5 9 12 9zM12 9c1.5-3 5-4 5.5-1.8C18 9 14.5 9 12 9z',
		inbox: 'M3 13l3-8h12l3 8v6H3zM3 13h5l1 3h6l1-3h5',
		folder: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
		bell: 'M6 16v-5a6 6 0 0 1 12 0v5l2 2H4zM10 21h4',
		clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2',
		play: 'M7 5l12 7-12 7z',
		pause: 'M8 5v14M16 5v14',
		mic: 'M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3',
		micOff: 'M3 3l18 18M9 9v3a3 3 0 0 0 5.1 2.1M15 9.3V6a3 3 0 0 0-5.7-1.3M5 11a7 7 0 0 0 11.5 5.4M19 11a7 7 0 0 1-.6 2.8M12 18v3',
		phone: 'M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z',
		smartphone: 'M8 2h8a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1zM11 18h2',
		monitor: 'M3 4h18v12H3zM8 20h8M12 16v4',
		keyboard: 'M3 6h18v12H3zM7 10h.01M11 10h.01M15 10h.01M7 14h10',
		printer: 'M7 9V3h10v6M7 18H5a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2M7 14h10v7H7z',
		terminal: 'M4 6l5 6-5 6M12 18h8',
		globe: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18',
		upload: 'M12 16V4M7 9l5-5 5 5M5 20h14',
		image: 'M4 5h16v14H4zM4 16l5-5 4 4 2.5-2.5L20 17M15 9.5h.01',
		film: 'M4 4h16v16H4zM8 4v16M16 4v16M4 9h4M4 15h4M16 9h4M16 15h4',
		music: 'M9 18V5l11-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM20 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0z',
		search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4',
		copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
		'folder-plus': 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM12 11v6M9 14h6',
		'file-text': 'M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5M9 13h6M9 17h4',
		list: 'M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01',
		move: 'M5 9l-3 3 3 3M9 5l3-3 3 3M15 19l-3 3-3-3M19 9l3 3-3 3M2 12h20M12 2v20',
		volume: 'M11 5 6 9H3v6h3l5 4V5zM15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13',
		'bell-off': 'M3 3l18 18M8.5 5.2A6 6 0 0 1 18 11v4M6 11v5l-2 2h14M10 21h4'
	};
</script>

<script lang="ts">
	let {
		name,
		size = 18,
		stroke = 2,
		class: cls = ''
	}: { name: string; size?: number; stroke?: number; class?: string } = $props();
</script>

<svg
	class={cls}
	width={size}
	height={size}
	viewBox="0 0 24 24"
	fill="none"
	stroke="currentColor"
	stroke-width={stroke}
	stroke-linecap="round"
	stroke-linejoin="round"
	aria-hidden="true"
>
	<path d={paths[name] ?? paths.more} />
</svg>
