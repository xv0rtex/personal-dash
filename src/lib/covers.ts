// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Portadas de libros y pelis: solo letra sobre un color, siempre el mismo para el mismo título
const COLORS: [string, string][] = [
	['#c8702c', '#1b0f06'],
	['#23423a', '#f3f2ee'],
	['#3a5a86', '#f3f2ee'],
	['#e0b93b', '#1d1704'],
	['#a33a34', '#fbeeea'],
	['#2a2b33', '#f3f2ee'],
	['#2f6b7e', '#f3f2ee'],
	['#dcd8cc', '#1d1c18'],
	['#5b4a7d', '#f3f0fa'],
	['#7f8f4a', '#14170a']
];

export function coverOf(title: string): { bg: string; ink: string } {
	let h = 7;
	for (const c of title) h = (h * 31 + c.codePointAt(0)!) >>> 0;
	const [bg, ink] = COLORS[h % COLORS.length];
	return { bg, ink };
}
