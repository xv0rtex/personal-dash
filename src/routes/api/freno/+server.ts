// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { json } from '@sveltejs/kit';
import { body } from '#lib/server/http.ts';
import { frenoSettings, saveFreno } from '#lib/server/freno.ts';

// Ajustes › Freno al scroll: si pregunta, cada cuánto y tus ideas
export async function PUT({ request }) {
	saveFreno(await body(request));
	return json(frenoSettings());
}
