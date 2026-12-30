// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Tu web de gastos: movimientos, presupuestos, metas de ahorro, cuentas y recurrentes.
// Solo lectura, con el token de API de larga duración que generas en sus Ajustes.
// Los importes llegan siempre en positivo; gasto o ingreso lo dice «ingreso».
import { Agent, fetch as undiciFetch } from 'undici';
import { config } from '../config';
import { cached } from '../cache';
import { localParts } from '#lib/time.ts';

// ---- Lo que devuelve la API --------------------------------------------------

type ApiMov = {
	id: number;
	cantidad: number;
	ingreso: boolean;
	asunto: string | null;
	fecha: string;
	mesAsignado: number | null;
	anioAsignado: number | null;
	categoriaId: number | null;
	categoriaNombre: string | null;
	subcategoriaId: number | null;
	subcategoriaNombre: string | null;
	cuentaId: number | null;
	cuentaNombre: string | null;
};
type ApiMovs = { movimientos: ApiMov[]; balanceTotal: number; totalIngresos: number; totalGastos: number };
type ApiPresupuesto = {
	id: number;
	categoriaId: number | null;
	subcategoriaId: number | null;
	etiqueta: string | null;
	categoriaNombre: string | null;
	subcategoriaNombre: string | null;
	concepto: string | null;
	limite: number;
	gastado: number;
	restante: number;
	porcentaje: number;
	excedido: boolean;
};
type ApiMeta = { id: number; nombre: string; objetivo: number; saldoActual: number; porcentaje: number; completado: boolean; fechaLimite: string | null };
type ApiCuenta = { id: number; nombre: string; tipo: string; saldoActual: number; activa: boolean; ultimosDigitos: string | null };
type ApiRecurrente = {
	id: number;
	cantidad: number;
	ingreso: boolean;
	asunto: string | null;
	fechaInicio: string;
	frecuencia: string;
	fechaFin: string | null;
	activo: boolean;
	ultimaFechaEjecutada: string | null;
	categoriaNombre: string | null;
	cuentaNombre: string | null;
};

// ---- Lo que usa el dashboard -------------------------------------------------

export type Mov = {
	id: number;
	cantidad: number;
	ingreso: boolean;
	asunto: string;
	fecha: string;
	/** Mes al que lo asignaste (YYYY-MM): es el que cuenta para los totales */
	mes: string;
	categoria: string;
	subcategoria: string | null;
	cuenta: string | null;
};
export type CatTotal = { nombre: string; total: number; pct: number; n: number; subs: { nombre: string; total: number }[] };
export type Presupuesto = { etiqueta: string; limite: number; gastado: number; restante: number; pct: number; excedido: boolean };
export type Meta = { nombre: string; objetivo: number; ahorrado: number; pct: number; completado: boolean; fechaLimite: string | null };
export type Cuenta = { nombre: string; tipo: string; saldo: number; digitos: string | null };
export type Recurrente = { asunto: string; cantidad: number; ingreso: boolean; categoria: string; frecuencia: string; proxima: string | null; alMes: number };
export type MesTotal = { mes: string; gastos: number; ingresos: number };

export type MonthSummary = {
	mes: string;
	esActual: boolean;
	moneda: string;
	gastos: number;
	ingresos: number;
	balance: number;
	movimientos: number;
	/** El mes anterior entero y, si este es el actual, lo que llevabas a estas alturas */
	anterior: { mes: string; gastos: number; ingresos: number; hastaHoy: number | null };
	porCategoria: CatTotal[];
	/** Gasto acumulado día a día (este mes y el anterior, para comparar) */
	acumulado: number[];
	acumuladoAnterior: number[];
	/** Todos los del mes, del más reciente al más antiguo */
	ultimos: Mov[];
	presupuestos: Presupuesto[];
	metas: Meta[];
	cuentas: Cuenta[];
	saldoTotal: number;
	recurrentes: Recurrente[];
	recurrentesAlMes: number;
	tendencia: MesTotal[];
	/** Días que le quedan al token (aviso cuando falta poco) */
	tokenDias: number | null;
	/** La cuenta que se puede quitar con el botón (si la tienes) y si ahora está quitada */
	cuentaExcluible: string | null;
	/** Lo que pone el botón */
	botonExcluir: string;
	excluyendo: boolean;
};

const insecure = new Agent({ connect: { rejectUnauthorized: false } });

async function get<T>(path: string): Promise<T> {
	const ctrl = new AbortController();
	const t = setTimeout(() => ctrl.abort(), 10_000);
	try {
		const init = { headers: { Authorization: `Bearer ${config.gastosToken}`, Accept: 'application/json' }, signal: ctrl.signal };
		const res = config.gastosInsecure
			? await undiciFetch(`${config.gastosUrl}${path}`, { ...init, dispatcher: insecure })
			: await fetch(`${config.gastosUrl}${path}`, init);
		if (res.status === 401)
			throw new Error('Tu web de gastos no acepta el token (revocado o caducado): genera uno nuevo en sus Ajustes y ponlo en GASTOS_TOKEN.');
		if (!res.ok) {
			let msg = '';
			try {
				msg = ((await res.json()) as { error?: string }).error ?? '';
			} catch {
				/* sin cuerpo */
			}
			throw new Error(`La web de gastos respondió ${res.status}${msg ? `: ${msg}` : ''}`);
		}
		return (await res.json()) as T;
	} catch (e) {
		if (e instanceof Error && e.name === 'AbortError') throw new Error('La web de gastos no responde (10 s)');
		if (e instanceof TypeError) throw new Error(`No llego a la web de gastos (${config.gastosUrl}): ${(e.cause as Error)?.message ?? e.message}`);
		throw e;
	} finally {
		clearTimeout(t);
	}
}

const ym = (y: number, m: number) => `${y}-${String(m).padStart(2, '0')}`;
export const currentMonth = () => localParts().date.slice(0, 7);
export function shiftMonth(month: string, n: number): string {
	const [y, m] = month.split('-').map(Number);
	const d = new Date(Date.UTC(y, m - 1 + n, 1));
	return ym(d.getUTCFullYear(), d.getUTCMonth() + 1);
}
const daysIn = (month: string) => {
	const [y, m] = month.split('-').map(Number);
	return new Date(Date.UTC(y, m, 0)).getUTCDate();
};
const round = (n: number) => Math.round(n * 100) / 100;

function toMov(m: ApiMov): Mov {
	const mes = m.anioAsignado && m.mesAsignado ? ym(m.anioAsignado, m.mesAsignado) : m.fecha.slice(0, 7);
	return {
		id: m.id,
		cantidad: Math.abs(Number(m.cantidad) || 0),
		ingreso: !!m.ingreso,
		asunto: (m.asunto ?? '').trim() || m.subcategoriaNombre || m.categoriaNombre || 'Sin concepto',
		fecha: m.fecha,
		mes,
		categoria: m.categoriaNombre || 'Sin categoría',
		subcategoria: m.subcategoriaNombre || null,
		cuenta: m.cuentaNombre || null
	};
}

/** Todo el historial (para la tendencia y comparar meses). */
export function allMovements(): Promise<Mov[]> {
	return cached('gastos:todo', 3 * 60_000, async () => (await get<ApiMovs>('/api/movimientos')).movimientos.map(toMov));
}

/** Los de un mes (por el mes asignado, como en tu web). */
export function monthMovements(month: string): Promise<Mov[]> {
	const [y, m] = month.split('-').map(Number);
	return cached(`gastos:mes:${month}`, 3 * 60_000, async () => (await get<ApiMovs>(`/api/movimientos?mes=${m}&anio=${y}`)).movimientos.map(toMov));
}

/** Entre dos fechas (por la fecha del movimiento). */
export async function rangeMovements(from: string, to: string): Promise<Mov[]> {
	return cached(`gastos:rango:${from}:${to}`, 3 * 60_000, async () =>
		(await get<ApiMovs>(`/api/movimientos?desde=${from}&hasta=${to}`)).movimientos.map(toMov)
	);
}

function goals() {
	return cached('gastos:objetivos', 3 * 60_000, () => get<{ presupuestos: ApiPresupuesto[]; objetivos: ApiMeta[] }>('/api/objetivos'));
}
const accounts = () => cached('gastos:cuentas', 5 * 60_000, () => get<ApiCuenta[]>('/api/cuentas'));
const recurring = () => cached('gastos:recurrentes', 10 * 60_000, () => get<ApiRecurrente[]>('/api/recurrentes'));

/** La moneda de tu perfil (EUR si no se sabe). */
function currency(): Promise<string> {
	return cached('gastos:moneda', 60 * 60_000, async () => {
		try {
			const p = await get<Record<string, unknown>>('/api/perfil');
			const v = [p.moneda, p.currency, p.divisa, (p.ajustes as Record<string, unknown> | undefined)?.moneda].find(
				(x) => typeof x === 'string' && /^[A-Z]{3}$/.test(x)
			);
			return (v as string) ?? 'EUR';
		} catch {
			return 'EUR';
		}
	});
}

/** Días hasta que caduca el token (lo lleva dentro: es un JWT). */
function tokenDays(): number | null {
	try {
		const payload = JSON.parse(Buffer.from(config.gastosToken.split('.')[1], 'base64url').toString('utf8')) as { exp?: number };
		return payload.exp ? Math.floor((payload.exp * 1000 - Date.now()) / 86_400_000) : null;
	} catch {
		return null;
	}
}

// ---- Cálculos ----------------------------------------------------------------

export function byCategory(movs: Mov[]): CatTotal[] {
	const out = new Map<string, { total: number; n: number; subs: Map<string, number> }>();
	for (const m of movs) {
		if (m.ingreso) continue;
		const c = out.get(m.categoria) ?? { total: 0, n: 0, subs: new Map() };
		c.total += m.cantidad;
		c.n++;
		const sub = m.subcategoria ?? 'Otros';
		c.subs.set(sub, (c.subs.get(sub) ?? 0) + m.cantidad);
		out.set(m.categoria, c);
	}
	const total = [...out.values()].reduce((s, c) => s + c.total, 0) || 1;
	return [...out.entries()]
		.map(([nombre, c]) => ({
			nombre,
			total: round(c.total),
			n: c.n,
			pct: Math.round((c.total / total) * 1000) / 10,
			subs: [...c.subs.entries()].map(([n, t]) => ({ nombre: n, total: round(t) })).sort((a, b) => b.total - a.total)
		}))
		.sort((a, b) => b.total - a.total);
}

const sumOf = (movs: Mov[], ingreso: boolean) => round(movs.filter((m) => m.ingreso === ingreso).reduce((s, m) => s + m.cantidad, 0));

/** Día del mes en el que cuenta un movimiento (si la fecha cae fuera de su mes asignado, al borde). */
function dayIn(m: Mov, month: string): number {
	if (m.fecha.slice(0, 7) === month) return Number(m.fecha.slice(8, 10));
	return m.fecha < month ? 1 : daysIn(month);
}

function cumulative(movs: Mov[], month: string, upTo: number): number[] {
	const days = new Array(daysIn(month)).fill(0);
	for (const m of movs) if (!m.ingreso) days[dayIn(m, month) - 1] += m.cantidad;
	const out: number[] = [];
	let acc = 0;
	for (let i = 0; i < Math.min(upTo, days.length); i++) out.push(round((acc += days[i])));
	return out;
}

const STEP: Record<string, { months?: number; days?: number; perMonth: number }> = {
	semana: { days: 7, perMonth: 52 / 12 },
	dos_semanas: { days: 14, perMonth: 26 / 12 },
	mes: { months: 1, perMonth: 1 },
	dos_meses: { months: 2, perMonth: 0.5 },
	anio: { months: 12, perMonth: 1 / 12 }
};

function addStep(date: string, f: string): string {
	const s = STEP[f] ?? STEP.mes;
	const [y, m, d] = date.split('-').map(Number);
	if (s.days) return new Date(Date.UTC(y, m - 1, d + s.days)).toISOString().slice(0, 10);
	// Mismo día del mes (o el último si no existe: 31 → 30)
	const target = new Date(Date.UTC(y, m - 1 + (s.months ?? 1), 1));
	const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
	target.setUTCDate(Math.min(d, last));
	return target.toISOString().slice(0, 10);
}

function nextCharge(r: ApiRecurrente, today: string): string | null {
	let d = r.ultimaFechaEjecutada ? addStep(r.ultimaFechaEjecutada, r.frecuencia) : r.fechaInicio;
	for (let i = 0; i < 500 && d < today; i++) d = addStep(d, r.frecuencia);
	return r.fechaFin && d > r.fechaFin ? null : d;
}

function recurrents(list: ApiRecurrente[]): Recurrente[] {
	const today = localParts().date;
	return list
		.filter((r) => r.activo)
		.map((r) => ({
			asunto: (r.asunto ?? '').trim() || r.categoriaNombre || 'Recurrente',
			cantidad: round(Math.abs(r.cantidad)),
			ingreso: !!r.ingreso,
			categoria: r.categoriaNombre || 'Sin categoría',
			frecuencia: r.frecuencia,
			proxima: nextCharge(r, today),
			alMes: round(Math.abs(r.cantidad) * (STEP[r.frecuencia]?.perMonth ?? 1))
		}))
		.filter((r) => r.proxima)
		.sort((a, b) => (a.proxima ?? '').localeCompare(b.proxima ?? ''));
}

const mapBudget = (p: ApiPresupuesto): Presupuesto => ({
	etiqueta: p.etiqueta || [p.categoriaNombre, p.subcategoriaNombre].filter(Boolean).join(' · ') || p.concepto || 'Presupuesto',
	limite: round(p.limite),
	gastado: round(p.gastado),
	restante: round(p.restante),
	pct: Math.round(p.porcentaje ?? (p.limite ? (p.gastado / p.limite) * 100 : 0)),
	excedido: !!p.excedido
});

const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
/** ¿Es de la cuenta que se quita? (por el nombre: «Banco» vale para «Banco débito») */
const inAccount = (cuenta: string | null | undefined, name: string) => !!cuenta && !!name && norm(cuenta).includes(norm(name));

/** Quita los movimientos de la cuenta de GASTOS_EXCLUDE_ACCOUNT (la vista por defecto, si la pones). */
const withoutExcluded = (movs: Mov[]) => {
	const name = config.gastosExcludeAccount;
	return name ? movs.filter((m) => !inAccount(m.cuenta, name)) : movs;
};

/** Todo lo de la página de Gastos para un mes (YYYY-MM). Por defecto sin la cuenta de GASTOS_EXCLUDE_ACCOUNT. */
export async function monthSummary(month: string, excluir = true): Promise<MonthSummary> {
	const cur = currentMonth();
	const esActual = month === cur;
	const prevMonth = shiftMonth(month, -1);
	const [todos, objetivos, todasCuentas, todosRecs, moneda] = await Promise.all([
		allMovements(),
		goals(),
		accounts().catch(() => [] as ApiCuenta[]),
		recurring().catch(() => [] as ApiRecurrente[]),
		currency()
	]);
	// La cuenta que se puede quitar: solo si de verdad la tienes (en las cuentas o en algún movimiento)
	const name = config.gastosExcludeAccount;
	const match = name
		? (todasCuentas.find((c) => inAccount(c.nombre, name))?.nombre ?? todos.find((m) => inAccount(m.cuenta, name))?.cuenta ?? null)
		: null;
	const sin = excluir && !!match;
	const all = sin ? todos.filter((m) => !inAccount(m.cuenta, name)) : todos;
	const cuentas = sin ? todasCuentas.filter((c) => !inAccount(c.nombre, name)) : todasCuentas;
	const recs = sin ? todosRecs.filter((r) => !inAccount(r.cuentaNombre, name)) : todosRecs;
	const movs = all.filter((m) => m.mes === month);
	const prev = all.filter((m) => m.mes === prevMonth);
	const today = Number(localParts().date.slice(8, 10));
	const upTo = esActual ? today : daysIn(month);
	const acumuladoAnterior = cumulative(prev, prevMonth, daysIn(prevMonth));

	const tendencia: MesTotal[] = [];
	for (let i = 11; i >= 0; i--) {
		const mm = shiftMonth(month, -i);
		const list = all.filter((m) => m.mes === mm);
		tendencia.push({ mes: mm, gastos: sumOf(list, false), ingresos: sumOf(list, true) });
	}
	// Sin datos antes de que empezaras a apuntar: no se enseñan meses vacíos al principio
	while (tendencia.length > 1 && tendencia[0].gastos === 0 && tendencia[0].ingresos === 0) tendencia.shift();

	const sorted = [...movs].sort((a, b) => b.fecha.localeCompare(a.fecha) || b.id - a.id);
	const recurrentes = recurrents(recs);
	const activas = cuentas.filter((c) => c.activa !== false);
	return {
		mes: month,
		esActual,
		moneda,
		gastos: sumOf(movs, false),
		ingresos: sumOf(movs, true),
		balance: round(sumOf(movs, true) - sumOf(movs, false)),
		movimientos: movs.length,
		anterior: {
			mes: prevMonth,
			gastos: sumOf(prev, false),
			ingresos: sumOf(prev, true),
			hastaHoy: esActual ? (acumuladoAnterior[Math.min(today, acumuladoAnterior.length) - 1] ?? 0) : null
		},
		porCategoria: byCategory(movs),
		acumulado: cumulative(movs, month, upTo),
		acumuladoAnterior,
		ultimos: sorted,
		// La API solo los da del mes en curso
		presupuestos: esActual ? objetivos.presupuestos.map(mapBudget).sort((a, b) => b.pct - a.pct) : [],
		metas: objetivos.objetivos.map((o) => ({
			nombre: o.nombre,
			objetivo: round(o.objetivo),
			ahorrado: round(o.saldoActual),
			pct: Math.round(o.porcentaje),
			completado: !!o.completado,
			fechaLimite: o.fechaLimite
		})),
		cuentas: activas.map((c) => ({ nombre: c.nombre, tipo: c.tipo, saldo: round(c.saldoActual), digitos: c.ultimosDigitos })),
		saldoTotal: round(activas.reduce((s, c) => s + (Number(c.saldoActual) || 0), 0)),
		recurrentes,
		recurrentesAlMes: round(recurrentes.filter((r) => !r.ingreso).reduce((s, r) => s + r.alMes, 0)),
		tendencia,
		tokenDias: tokenDays(),
		cuentaExcluible: match,
		botonExcluir: config.gastosExcludeLabel || `Sin ${match ?? ''}`,
		excluyendo: sin
	};
}

/** Lo justo para la tarjeta de Hoy (solo el mes actual y el anterior). */
export type MonthCard = {
	mes: string;
	moneda: string;
	gastos: number;
	ingresos: number;
	hastaHoyAnterior: number;
	top: { nombre: string; total: number; pct: number }[];
	alertas: Presupuesto[];
	/** Lo que pone el botón de la vista sin esa cuenta (si se aplica), para enseñarlo en la tarjeta */
	vista: string | null;
};

export async function monthCard(): Promise<MonthCard> {
	const month = currentMonth();
	const prevMonth = shiftMonth(month, -1);
	const [todos, todosPrev, objetivos, moneda] = await Promise.all([
		monthMovements(month),
		monthMovements(prevMonth),
		goals().catch(() => ({ presupuestos: [], objetivos: [] })),
		currency()
	]);
	// Como en Gastos: por defecto, sin la cuenta excluida
	const movs = withoutExcluded(todos);
	const prev = withoutExcluded(todosPrev);
	const name = config.gastosExcludeAccount;
	const vista = name && [...todos, ...todosPrev].some((m) => inAccount(m.cuenta, name)) ? config.gastosExcludeLabel || `Sin ${name}` : null;
	const today = Number(localParts().date.slice(8, 10));
	const acc = cumulative(prev, prevMonth, daysIn(prevMonth));
	return {
		vista,
		mes: month,
		moneda,
		gastos: sumOf(movs, false),
		ingresos: sumOf(movs, true),
		hastaHoyAnterior: acc[Math.min(today, acc.length) - 1] ?? 0,
		top: byCategory(movs)
			.slice(0, 4)
			.map((c) => ({ nombre: c.nombre, total: c.total, pct: c.pct })),
		alertas: objetivos.presupuestos
			.map(mapBudget)
			.filter((p) => p.pct >= 80)
			.sort((a, b) => b.pct - a.pct)
	};
}

/** Para el asistente: un mes o un rango de fechas, opcionalmente de una categoría. */
export async function expensesForAssistant(input: { month?: string; from?: string; to?: string; category?: string; all_accounts?: boolean }) {
	const isDay = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
	let movs: Mov[];
	let periodo: string;
	if (isDay(input.from) || isDay(input.to)) {
		const from = isDay(input.from) ? input.from : '2000-01-01';
		const to = isDay(input.to) ? input.to : localParts().date;
		movs = await rangeMovements(from, to);
		periodo = `del ${from} al ${to}`;
	} else {
		const month = typeof input.month === 'string' && /^\d{4}-\d{2}$/.test(input.month) ? input.month : currentMonth();
		movs = await monthMovements(month);
		periodo = `mes ${month}`;
	}
	const excl = config.gastosExcludeAccount;
	const sinCuenta = !input.all_accounts && !!excl && movs.some((m) => inAccount(m.cuenta, excl));
	if (sinCuenta) movs = withoutExcluded(movs);
	const cat = typeof input.category === 'string' ? input.category.trim().toLowerCase() : '';
	if (cat) movs = movs.filter((m) => m.categoria.toLowerCase().includes(cat) || (m.subcategoria ?? '').toLowerCase().includes(cat));
	const [moneda, objetivos] = await Promise.all([currency(), goals().catch(() => null)]);
	const gastos = movs.filter((m) => !m.ingreso);
	return {
		periodo,
		moneda,
		cuentas: sinCuenta ? `Sin la cuenta ${excl} (vista ${config.gastosExcludeLabel || 'por defecto'}); con all_accounts=true, todas` : 'Todas',
		...(cat ? { filtro_categoria: input.category } : {}),
		total_gastos: sumOf(movs, false),
		total_ingresos: sumOf(movs, true),
		por_categoria: byCategory(movs).map((c) => ({ categoria: c.nombre, total: c.total, porcentaje: c.pct, subcategorias: c.subs })),
		mayores_gastos: [...gastos]
			.sort((a, b) => b.cantidad - a.cantidad)
			.slice(0, 8)
			.map((m) => ({ fecha: m.fecha, concepto: m.asunto, importe: m.cantidad, categoria: m.categoria })),
		movimientos: movs.length <= 60 ? movs.map((m) => ({ fecha: m.fecha, concepto: m.asunto, importe: m.cantidad, ingreso: m.ingreso, categoria: m.categoria, subcategoria: m.subcategoria })) : `${movs.length} movimientos (demasiados para listarlos)`,
		presupuestos_mes_actual: objetivos?.presupuestos.map(mapBudget) ?? 'No disponibles'
	};
}
