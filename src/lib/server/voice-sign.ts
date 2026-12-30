// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Firma de cada petición del dashboard al servidor de voz (auditoría M8). Antes era un token fijo
// por propósito (HMAC de «assist», «health»…): quien lo viera una vez en la LAN valía para siempre.
// Ahora va con la hora y un número de un solo uso: «ts.nonce.firma», válido 5 minutos y una sola vez.
import { createHmac, randomBytes } from 'node:crypto';
import { config } from './config';

/** La cabecera Authorization para pedir `purpose` al servidor de voz */
export function voiceAuth(purpose: string): string {
	const ts = Math.floor(Date.now() / 1000);
	const nonce = randomBytes(12).toString('base64url');
	const sig = createHmac('sha256', config.voiceSecret).update(`${purpose}:${ts}:${nonce}`).digest('base64url');
	return `Bearer ${ts}.${nonce}.${sig}`;
}
