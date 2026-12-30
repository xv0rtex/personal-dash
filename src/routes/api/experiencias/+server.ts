// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error, json } from '@sveltejs/kit';
import { body, errMsg } from '#lib/server/http.ts';
import { addExperience } from '#lib/server/experiencias.ts';

export async function POST({ request }) {
	const b = await body(request);
	try {
		const { experience, warning } = await addExperience(b);
		return json({ id: experience.id, warning });
	} catch (e) {
		error(400, errMsg(e));
	}
}
