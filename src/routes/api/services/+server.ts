// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Servicios desplegados: las URLs que se vigilan y cómo avisar si se caen.
import { error, json } from '@sveltejs/kit';
import { body, errMsg } from '#lib/server/http.ts';
import { addService, deleteService, listServices, runServiceChecks, updateService } from '#lib/server/services.ts';

export async function GET() {
	return json(listServices());
}

export async function POST({ request }) {
	const b = await body(request);
	try {
		const s = addService(b);
		// Primera comprobación ya, para que no salga «sin comprobar» un minuto
		await runServiceChecks({ id: s.id, force: true }).catch(() => {});
		return json(listServices().find((x) => x.id === s.id));
	} catch (e) {
		error(400, errMsg(e));
	}
}

export async function PATCH({ request }) {
	const b = await body(request);
	try {
		const before = Number(b.id);
		const s = updateService(before, b);
		if (s.status === 'unknown') await runServiceChecks({ id: s.id, force: true }).catch(() => {});
		return json(listServices().find((x) => x.id === s.id));
	} catch (e) {
		error(400, errMsg(e));
	}
}

export async function DELETE({ request }) {
	const b = await body(request);
	deleteService(Number(b.id));
	return json({ ok: true });
}
