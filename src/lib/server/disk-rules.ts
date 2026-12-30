// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Cuentas de la salud de un disco que no dependen de nada (ni base de datos ni red): a qué ritmo se
// gasta, cuánto le queda y cómo se resumen las lecturas para la gráfica. Tests en disk-rules.test.ts.

export type DayRow = { date: string; at: number; tmin: number | null; tavg: number | null; tmax: number | null; used: number | null; w0: number | null; written: number | null };
export type Point = { t: number; v: number; lo: number; hi: number };

const DAY = 86_400_000;

/** Media, mínima y máxima de cada tramo de `step` ms */
export function buckets(rows: { at: number; temp: number }[], step: number): Point[] {
	const by = new Map<number, number[]>();
	for (const r of rows) {
		const k = Math.floor(r.at / step) * step;
		const l = by.get(k);
		if (l) l.push(r.temp);
		else by.set(k, [r.temp]);
	}
	return [...by].sort((a, b) => a[0] - b[0]).map(([t, l]) => ({ t, v: l.reduce((a, b) => a + b, 0) / l.length, lo: Math.min(...l), hi: Math.max(...l) }));
}

/** Lo escrito cada día. El primero cuenta desde su primera lectura; si el contador baja (disco nuevo), también. */
export function writtenPerDay(days: DayRow[]): { date: string; bytes: number }[] {
	const out: { date: string; bytes: number }[] = [];
	let prev: DayRow | null = null;
	for (const d of days) {
		if (d.written == null) continue;
		// Tras días sin datos, lo de en medio no es de hoy
		const follows = prev?.written != null && d.written >= prev.written && Date.parse(d.date) - Date.parse(prev.date) === DAY;
		out.push({ date: d.date, bytes: Math.max(0, d.written - (follows ? prev!.written! : (d.w0 ?? d.written))) });
		prev = d;
	}
	return out;
}

export type Forecast = {
	/** Bytes que se escriben al día */
	perDay: number | null;
	/** De dónde sale el ritmo: de los últimos días guardados, de lo escrito desde que arrancó el servidor o de toda la vida del disco */
	basis: 'recent' | 'boot' | 'life';
	/** Días hasta el 100 % a este ritmo (0 si ya está) */
	daysLeft: number | null;
};

/** Ritmo de escritura y cuánto falta para el 100 % de la vida que calcula el fabricante */
export function forecast(now: { used: number | null; written: number | null; hours: number | null; boot?: { written: number; uptime: number } | null }, days: DayRow[]): Forecast {
	let rows = days.filter((d) => d.written != null).slice(-31);
	// Si el contador ha bajado es otro disco: solo cuenta lo de después
	const cut = rows.findLastIndex((d, i) => i > 0 && d.written! < rows[i - 1].written!);
	if (cut > 0) rows = rows.slice(cut);
	const first = rows[0];
	const last = rows.at(-1);
	const span = first && last ? (last.at - first.at) / DAY : 0;
	const lifeDays = now.hours ? now.hours / 24 : null;
	const recent = span >= 3 ? (last!.written! - first.written!) / span : null;
	// La media de toda la vida arrastra épocas de mucho uso: mejor lo de este arranque si lleva un día o más
	const boot = now.boot && now.boot.uptime >= 86_400 ? now.boot.written / (now.boot.uptime / 86_400) : null;
	const perDay = recent ?? boot ?? (now.written != null && lifeDays ? now.written / lifeDays : null);
	let daysLeft: number | null = null;
	if (now.used != null && now.used >= 100) daysLeft = 0;
	else if (now.used) {
		const pct = now.written && perDay != null ? (perDay * now.used) / now.written : lifeDays ? now.used / lifeDays : null;
		if (pct) daysLeft = Math.round((100 - now.used) / pct);
	}
	return { perDay, basis: recent != null ? 'recent' : boot != null ? 'boot' : 'life', daysLeft };
}

export type HealthMark = { used: number | null; spareLow: boolean; critical: number; errors: number };

/** Qué ha empeorado desde la última vez, dicho para un aviso. null si nada. */
export function worse(prev: HealthMark, now: HealthMark): { title: string; important: boolean } | null {
	if (now.critical && now.critical !== prev.critical) return { title: 'da un aviso crítico', important: true };
	if (now.spareLow && !prev.spareLow) return { title: 'se está quedando sin celdas de reserva', important: true };
	if (now.errors > prev.errors) return { title: `tiene errores nuevos (${now.errors})`, important: true };
	if (now.used != null && prev.used != null && now.used > prev.used && now.used >= 80) return { title: `ha subido al ${now.used} % de desgaste`, important: now.used >= 95 };
	return null;
}

/** Lo escrito desde la última lectura de un contador que vuelve a cero al reiniciar */
export function counterDelta(prev: { raw: number; at: number } | null, raw: number, now: number): number {
	// Primera vez, o tanto rato sin mirar que no se sabe de qué día es
	if (!prev || now - prev.at > DAY) return 0;
	return raw >= prev.raw ? raw - prev.raw : raw;
}

export type Writer = { id: string; perDay: number };

/** Reparto de lo escrito en un disco: cada máquina y, lo que falta hasta el total, el propio servidor */
export function writers(total: number, sources: { id: string; bytes: number }[], days: number): Writer[] {
	if (days <= 0) return [];
	const known = sources.reduce((n, s) => n + s.bytes, 0);
	const by = new Map<string, number>([['host', Math.max(0, total - known)]]);
	for (const s of sources) by.set(s.id, (by.get(s.id) ?? 0) + s.bytes);
	return [...by]
		.filter(([, bytes]) => bytes > 0)
		.map(([id, bytes]) => ({ id, perDay: bytes / days }))
		.sort((a, b) => b.perDay - a.perDay);
}

/** Junta lo de hoy con la media, por fuente. Manda lo de hoy; null es «aún no se sabe», no cero. */
export function withToday(today: Writer[] | null, avg: Writer[] | null): { id: string; today: number | null; perDay: number | null }[] {
	const of = (l: Writer[] | null, id: string) => l && (l.find((x) => x.id === id)?.perDay ?? 0);
	return [...new Set([...(today ?? []), ...(avg ?? [])].map((x) => x.id))]
		.map((id) => ({ id, today: of(today, id), perDay: of(avg, id) }))
		.sort((a, b) => (b.today ?? 0) - (a.today ?? 0) || (b.perDay ?? 0) - (a.perDay ?? 0));
}

export type SpaceLevel = 0 | 85 | 95;
/** Nivel de aviso de un almacenamiento. Para bajar de nivel tiene que vaciarse un poco más, y así no va y viene. */
export function spaceLevel(pct: number, prev: SpaceLevel): SpaceLevel {
	if (pct >= 95 || (prev === 95 && pct >= 93)) return 95;
	if (pct >= 85 || (prev >= 85 && pct >= 82)) return 85;
	return 0;
}

/** Días hasta que se llene, con lo que ha crecido en las últimas dos semanas. null si no crece o aún no se sabe. */
export function fullIn(rows: { at: number; used: number; total: number }[]): number | null {
	const last = rows.at(-1);
	if (!last) return null;
	const r = rows.filter((x) => x.at >= last.at - 14 * DAY);
	const span = (last.at - r[0].at) / DAY;
	if (span < 3) return null;
	const perDay = (last.used - r[0].used) / span;
	// Menos de un 0,05 % al día es ruido
	if (perDay < last.total * 0.0005) return null;
	return Math.max(0, Math.round((last.total - last.used) / perDay));
}
