// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Historial de los discos del servidor: temperatura, desgaste y datos escritos. Una lectura cada
// 5 minutos (30 días) y un resumen por día que no se borra.
import { db, getSetting, setSetting } from './db';
import { localParts, localToDate } from '#lib/time.ts';
import { buckets, counterDelta, forecast, withToday, worse, writers, writtenPerDay, type DayRow, type HealthMark, type Point, type Writer } from './disk-rules';
import { disksEnabled, hostSensors, type DriveTemp, type HostSensors } from './integrations/disks';
import { activeChannels, send } from './notify';
import { driveHot, driveLabel } from './temps';

const STEP = 5 * 60_000;
const KEEP_DAYS = 30;

/** Un disco es su sitio y su modelo: si cambias el NVMe por otro modelo, empieza de cero */
export const driveKey = (d: Pick<DriveTemp, 'name' | 'model'>) => `${d.name}:${d.model ?? ''}`;

const insertTemp = db.prepare('INSERT OR IGNORE INTO disk_temps (disk, at, temp) VALUES (?, ?, ?)');
const upsertDay = db.prepare(
	`INSERT INTO disk_days (disk, date, at, tmin, tmax, tsum, n, used, w0, written) VALUES (@disk, @date, @at, @temp, @temp, coalesce(@temp, 0), @n, @used, @written, @written)
	 ON CONFLICT(disk, date) DO UPDATE SET
		at = @at, tmin = min(coalesce(tmin, @temp), coalesce(@temp, tmin)), tmax = max(coalesce(tmax, @temp), coalesce(@temp, tmax)),
		tsum = tsum + coalesce(@temp, 0), n = n + @n, used = coalesce(@used, used), w0 = coalesce(w0, @written), written = coalesce(@written, written)`
);

export function recordDrive(d: DriveTemp, now: number) {
	const slot = Math.floor(now / STEP) * STEP;
	const disk = driveKey(d);
	// En reposo no hay lectura, y no pasa nada: queda un hueco
	if (d.temp == null && d.health?.percentage_used == null) return;
	db.transaction(() => {
		if (d.temp != null && !insertTemp.run(disk, slot, d.temp).changes) return;
		upsertDay.run({ disk, date: localParts(new Date(now)).date, at: now, temp: d.temp, n: d.temp == null ? 0 : 1, used: d.health?.percentage_used ?? null, written: d.health?.written_bytes ?? null });
	})();
}

// ---- Quién escribe -------------------------------------------------------------------
const HOST = 'host';
const lastIo = db.prepare('SELECT raw, at FROM io_last WHERE disk = ? AND source = ?');
const setIo = db.prepare('INSERT INTO io_last (disk, source, raw, at, since) VALUES (?, ?, ?, ?, ?) ON CONFLICT(disk, source) DO UPDATE SET raw = excluded.raw, at = excluded.at');
const addIo = db.prepare('INSERT INTO io_days (disk, source, date, bytes) VALUES (?, ?, ?, ?) ON CONFLICT(disk, source, date) DO UPDATE SET bytes = bytes + excluded.bytes');

export function recordWrites(s: HostSensors, now: number) {
	const date = localParts(new Date(now)).date;
	const one = (disk: string, source: string, raw: number, dev = '', first: { raw: number; at: number } | null = null) => {
		// El contador es del dispositivo: si la máquina cambia de loop, empieza otra cuenta
		const key = dev ? `${source}@${dev}` : source;
		const n = counterDelta((lastIo.get(disk, key) as { raw: number; at: number } | undefined) ?? first, raw, now);
		setIo.run(disk, key, raw, now, now);
		if (n > 0) addIo.run(disk, source, date, n);
	};
	db.transaction(() => {
		for (const d of s.drives) {
			if (!d.io) continue;
			one(driveKey(d), '*', d.io.written);
			for (const x of d.io.sources) one(driveKey(d), x.id, x.bytes, x.dev);
		}
		// Los servicios cuentan desde cero al arrancar el agente: uno que aparece hoy lo ha escrito todo ahora
		const known = (db.prepare('SELECT max(at) AS at FROM io_last WHERE disk = ?').get(HOST) as { at: number | null }).at;
		for (const u of s.host_io?.units ?? []) one(HOST, u.name, u.bytes, '', known ? { raw: 0, at: known } : null);
	})();
}

/** Suma de la última semana por fuente, y cuántos días abarca. null si aún no hay ni 6 horas. */
function weekOf(disk: string) {
	const { s: since } = db.prepare('SELECT min(since) AS s FROM io_last WHERE disk = ?').get(disk) as { s: number | null };
	const now = Date.now();
	if (!since || now - since < 6 * 3_600_000) return null;
	const from = localParts(new Date(now - 6 * 86_400_000)).date;
	const rows = db.prepare('SELECT source AS id, sum(bytes) AS bytes FROM io_days WHERE disk = ? AND date >= ? GROUP BY source').all(disk, from) as { id: string; bytes: number }[];
	return { rows, days: (now - Math.max(since, localToDate(from, '00:00').getTime())) / 86_400_000 };
}

/** Lo de hoy por fuente. «since», solo si se empezó a contar con el día ya empezado. */
function todayOf(disk: string) {
	const today = localParts().date;
	const rows = db.prepare('SELECT source AS id, bytes FROM io_days WHERE disk = ? AND date = ?').all(disk, today) as { id: string; bytes: number }[];
	const { s: since } = db.prepare('SELECT min(since) AS s FROM io_last WHERE disk = ?').get(disk) as { s: number | null };
	return { rows, since: since && since > localToDate(today, '00:00').getTime() + STEP ? since : null };
}

/** Quién escribe en este disco: hoy y, aparte, su media */
export function driveWriters(d: DriveTemp) {
	const avg = averageWriters(d);
	const t = todayOf(driveKey(d));
	const total = t.rows.find((r) => r.id === '*')?.bytes ?? null;
	if (!avg && total == null) return null;
	const today = total == null ? null : writers(total, t.rows.filter((r) => r.id !== '*'), 1);
	return { basis: avg?.basis ?? null, total, since: t.since, list: withToday(today, avg?.list ?? null) };
}

/** La última semana o, hasta que haya datos, desde que arrancó el servidor */
function averageWriters(d: DriveTemp): { basis: 'week' | 'boot'; list: Writer[] } | null {
	const w = weekOf(driveKey(d));
	if (w) return { basis: 'week', list: writers(w.rows.find((r) => r.id === '*')?.bytes ?? 0, w.rows.filter((r) => r.id !== '*'), w.days) };
	if (!d.io || d.io.uptime < 3600) return null;
	return { basis: 'boot', list: writers(d.io.written, d.io.sources, d.io.uptime / 86_400) };
}

/** Los servicios del propio servidor que más escriben, en cualquier disco */
export function hostUnits() {
	const w = weekOf(HOST);
	const today = todayOf(HOST).rows.map((r) => ({ id: r.id, perDay: r.bytes }));
	return withToday(today, w && w.rows.map((r) => ({ id: r.id, perDay: r.bytes / w.days }))).filter((r) => Math.max(r.today ?? 0, r.perDay ?? 0) >= 1e6).slice(0, 6);
}

/** Lo que ha empeorado desde la última lectura: un aviso por cada cambio, no cada día */
async function checkWear(d: DriveTemp) {
	const h = d.health;
	if (!h || d.kind !== 'nvme') return;
	const key = `disk.mark:${driveKey(d)}`;
	const now: HealthMark = {
		used: h.percentage_used ?? null,
		spareLow: h.available_spare != null && h.spare_threshold != null && h.available_spare <= h.spare_threshold,
		critical: h.critical_warning ?? 0,
		errors: h.media_errors ?? 0
	};
	const raw = getSetting(key);
	setSetting(key, JSON.stringify(now));
	if (!raw) return;
	const w = worse(JSON.parse(raw) as HealthMark, now);
	if (!w || getSetting('temps.alerts', '1') !== '1') return;
	await send(
		{ kind: 'disco', group: `disco:${driveKey(d)}`, title: `${driveLabel(d)} ${w.title}`, body: w.important ? 'Haz una copia de lo que tenga y ve pensando en cambiarlo.' : 'Mira en Casa › Discos a qué ritmo avanza y qué está escribiendo.', path: '/casa/discos', important: w.important },
		activeChannels().filter((c) => c !== 'speaker')
	);
}

let lastSlot = 0;
/** Desde el planificador, cada minuto: guarda como mucho una lectura cada 5 */
export async function sampleDrives(now = Date.now()) {
	const slot = Math.floor(now / STEP);
	if (!disksEnabled() || slot === lastSlot) return;
	const s = await hostSensors();
	if (!s?.drives.length) return;
	lastSlot = slot;
	recordWrites(s, now);
	for (const d of s.drives) {
		recordDrive(d, now);
		await checkWear(d);
	}
}

export const cleanupDrives = () => db.prepare('DELETE FROM disk_temps WHERE at < ?').run(Date.now() - KEEP_DAYS * 86_400_000);

export const RANGES = { '24h': { ms: 86_400_000, step: STEP }, '7d': { ms: 7 * 86_400_000, step: 30 * 60_000 }, '30d': { ms: 30 * 86_400_000, step: 2 * 3_600_000 }, '1a': { ms: 365 * 86_400_000, step: 86_400_000 } } as const;
export type Range = keyof typeof RANGES;

const daysOf = (disk: string) =>
	(db.prepare('SELECT date, at, tmin, CASE WHEN n > 0 THEN tsum / n END AS tavg, tmax, used, w0, written FROM disk_days WHERE disk = ? ORDER BY date').all(disk) as DayRow[]);

const ioDays = (disk: string) => db.prepare("SELECT date, bytes FROM io_days WHERE disk = ? AND source = '*' ORDER BY date").all(disk) as { date: string; bytes: number }[];

export function driveHistory(d: DriveTemp, range: Range) {
	const disk = driveKey(d);
	const { ms, step } = RANGES[range];
	const now = Date.now();
	const days = daysOf(disk);
	const from = now - ms;
	const temps: Point[] =
		range === '1a'
			? days.filter((x) => x.tavg != null && x.at >= from).map((x) => ({ t: Date.parse(x.date), v: x.tavg!, lo: x.tmin!, hi: x.tmax! }))
			: buckets(db.prepare('SELECT at, temp FROM disk_temps WHERE disk = ? AND at >= ? ORDER BY at').all(disk, from) as { at: number; temp: number }[], step);
	const h = d.health;
	return {
		temps,
		step,
		hot: driveHot(d),
		days: days.slice(-365),
		// Los NVMe llevan su propia cuenta; los demás, la del servidor
		written: (h?.written_bytes ? writtenPerDay(days) : ioDays(disk)).slice(-30),
		forecast: forecast({ used: h?.percentage_used ?? null, written: h?.written_bytes ?? null, hours: h?.power_on_hours ?? null, boot: d.io ?? null }, days)
	};
}

/** El agente del servidor es anterior a los datos de escritura: hay que actualizarlo */
export const agentOutdated = (drives: DriveTemp[]) => drives.length > 0 && drives.every((d) => !d.io);
