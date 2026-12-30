// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error, json } from '@sveltejs/kit';
import { deleteHabit, getHabit, setArchived, setLog, updateHabit } from '#lib/server/habits.ts';
import { parseHabit } from '#lib/server/habit-input.ts';
import { body, isDate } from '#lib/server/http.ts';

const load = (id: string) => {
	const h = getHabit(Number(id));
	if (!h) error(404, 'Hábito no encontrado');
	return h;
};

export async function PUT({ params, request }) {
	const h = load(params.id);
	updateHabit(h.id, parseHabit(await body(request)));
	return json({ ok: true });
}

// PATCH: archivar/restaurar o registrar un valor de un día concreto
export async function PATCH({ params, request }) {
	const h = load(params.id);
	const b = await body<{ archived?: boolean; date?: string; value?: number | null }>(request);
	if (typeof b.archived === 'boolean') setArchived(h.id, b.archived);
	if (isDate(b.date)) setLog(h.id, b.date, b.value === null || b.value === undefined ? null : Number(b.value));
	return json({ ok: true });
}

export function DELETE({ params }) {
	const h = load(params.id);
	if (!h.archived_at) error(400, 'Archívalo antes de borrarlo');
	deleteHabit(h.id);
	return json({ ok: true });
}
