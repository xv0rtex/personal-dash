// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error } from '@sveltejs/kit';
import { messageDocument, parseRef } from '#lib/server/mail.ts';
import { errMsg } from '#lib/server/http.ts';

// El cuerpo del correo, para un iframe aislado. Aunque se abra suelto, va en «sandbox»:
// sin scripts, sin formularios, sin acceso a esta web, y sin cargar nada de fuera salvo que
// pidas ver las imágenes (?img=1), que suelen ser píxeles de seguimiento.
export async function GET({ params, url }) {
	if (!parseRef(params.ref)) error(400, 'Correo no válido');
	let doc: string;
	try {
		doc = await messageDocument(params.ref);
	} catch (e) {
		error(502, errMsg(e));
	}
	const img = url.searchParams.get('img') === '1';
	const csp = [
		"default-src 'none'",
		"style-src 'unsafe-inline'",
		`img-src data:${img ? ' https: http:' : ''}`,
		'font-src data:',
		"form-action 'none'",
		"frame-ancestors 'self'",
		'sandbox allow-popups allow-popups-to-escape-sandbox'
	].join('; ');
	return new Response(doc, {
		headers: {
			'content-type': 'text/html; charset=utf-8',
			'content-security-policy': csp,
			'referrer-policy': 'no-referrer',
			'cache-control': 'no-store'
		}
	});
}
