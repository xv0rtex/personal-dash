// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error, json } from '@sveltejs/kit';
import { createHmac, randomBytes } from 'node:crypto';
import { config, integrations } from '#lib/server/config.ts';

// Billete de un minuto para abrir la llamada con el servidor de voz.
// Va firmado con VOICE_SECRET, así que el servidor de voz no necesita conocer tu sesión.
// Para conseguirlo hace falta sesión (passkey): el billete es lo que protege la llamada.
export function POST() {
	if (!integrations.call()) error(503, 'Configura VOICE_URL y VOICE_SECRET en el .env');
	const payload = Buffer.from(JSON.stringify({ exp: Date.now() + 60_000, n: randomBytes(8).toString('base64url') })).toString('base64url');
	const sig = createHmac('sha256', config.voiceSecret).update(payload).digest('base64url');
	// El navegador se conecta a este mismo dominio (/voz/call) y server.js lo pasa al servidor de voz
	const o = new URL(config.origin);
	return json({ url: `${o.protocol === 'http:' ? 'ws:' : 'wss:'}//${o.host}/voz/call`, ticket: `${payload}.${sig}` });
}
