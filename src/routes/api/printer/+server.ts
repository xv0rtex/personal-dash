// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error, json } from '@sveltejs/kit';
import { buildTicket, cleanTicket, printerStatus, printTicket, setSilence, TICKET_KINDS, type Ticket, type TicketKind } from '#lib/server/printer.ts';
import { invalidate } from '#lib/server/cache.ts';
import { errMsg } from '#lib/server/http.ts';

const kindOf = (v: unknown): TicketKind => {
	if (!(TICKET_KINDS as readonly string[]).includes(String(v))) error(400, 'Tipo de ticket desconocido');
	return v as TicketKind;
};
const opts = (o: { list?: unknown; project?: unknown }) => ({
	list: o.list ? String(o.list) : undefined,
	project: o.project ? Number(o.project) : undefined
});

// ?kind=dia|resumen|… → el ticket tal cual saldría (para la vista previa). Sin kind: estado de la impresora.
export async function GET({ url }) {
	const kind = url.searchParams.get('kind');
	if (!kind) return json({ status: await printerStatus() });
	try {
		return json({
			ticket: await buildTicket(
				kindOf(kind),
				opts({
					list: url.searchParams.get('list'),
					project: url.searchParams.get('project')
				})
			)
		});
	} catch (e) {
		if (e && typeof e === 'object' && 'status' in e) throw e;
		error(502, errMsg(e));
	}
}

// { kind, list?, project?, forzar? } imprime uno de los hechos · { ticket } imprime uno a mano · { silence: bool }
export async function POST({ request }) {
	const b = (await request.json().catch(() => ({}))) as {
		kind?: string;
		list?: string;
		project?: number;
		forzar?: boolean;
		ticket?: Ticket;
		silence?: boolean;
	};
	try {
		if (typeof b.silence === 'boolean') {
			await setSilence(b.silence);
			invalidate('printer:');
			return json({ status: await printerStatus() });
		}
		if (!(await printerStatus()).available) error(400, 'La impresora no está disponible en Home Assistant');
		const t = b.ticket ?? (await buildTicket(kindOf(b.kind), opts(b)));
		const c = cleanTicket(t);
		if (!c.mensaje && !c.tareas) error(400, 'El ticket está vacío: pon un mensaje o alguna tarea');
		const sent = await printTicket({
			...t,
			forzar: b.forzar ?? t.forzar,
			origen: 'dashboard'
		});
		return json({ ok: true, ticket: sent });
	} catch (e) {
		if (e && typeof e === 'object' && 'status' in e) throw e;
		error(502, errMsg(e));
	}
}
