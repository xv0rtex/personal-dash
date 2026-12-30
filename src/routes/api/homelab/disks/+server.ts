// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Discos externos del servidor: GET la lista · POST { name, on } los enciende o apaga.
import { error, json } from '@sveltejs/kit';
import { body, errMsg } from '#lib/server/http.ts';
import { disksEnabled, listDisks, setDiskPower } from '#lib/server/integrations/disks.ts';

export async function GET() {
	if (!disksEnabled()) error(404, 'Configura DISKS_URL y DISKS_TOKEN');
	try {
		return json({ disks: await listDisks() });
	} catch (e) {
		error(502, errMsg(e));
	}
}

export async function POST({ request }) {
	if (!disksEnabled()) error(404, 'Configura DISKS_URL y DISKS_TOKEN');
	const b = await body<{ name?: string; on?: boolean }>(request);
	if (typeof b.name !== 'string' || typeof b.on !== 'boolean') error(400, 'Faltan name y on');
	try {
		return json({ disk: await setDiskPower(b.name, b.on) });
	} catch (e) {
		error(409, errMsg(e));
	}
}
