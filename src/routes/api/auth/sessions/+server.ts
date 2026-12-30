// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Sesiones abiertas: verlas y cerrarlas (una o todas menos esta).
// OJO: /api/auth/* es pública en hooks (para el login), así que aquí se exige la sesión a mano.
import { error, json } from '@sveltejs/kit';
import { listSessions, revokeSessions } from '#lib/server/auth.ts';

export function GET({ locals }) {
	if (!locals.session) error(401, 'Entra primero');
	return json(listSessions(locals.session.id));
}

export function DELETE({ url, locals }) {
	if (!locals.session) error(401);
	const n = revokeSessions({ id: url.searchParams.get('id') ?? undefined, others: url.searchParams.get('others') === '1' }, locals.session.id);
	return json({ closed: n });
}
