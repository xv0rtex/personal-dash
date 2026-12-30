// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { uiLang } from '#lib/server/lang.ts';
import { aiBackend, config, integrations } from '#lib/server/config.ts';
import { getSetting } from '#lib/server/db.ts';
import { here } from '#lib/server/whereami.ts';
import { isConnected } from '#lib/server/integrations/google.ts';

export function load() {
	return {
		items: [
			{ id: 'google', name: 'Google Calendar', ok: integrations.google() && isConnected(), configured: integrations.google(), detail: integrations.google() ? (isConnected() ? `Calendarios: ${config.googleCalendars.join(', ')}` : 'Falta autorizar la cuenta') : 'Añade GOOGLE_CLIENT_ID y GOOGLE_CLIENT_SECRET al .env' },
			{ id: 'ha', name: 'Home Assistant', ok: integrations.ha(), configured: integrations.ha(), detail: integrations.ha() ? `${config.haUrl}${config.haNotifyService ? ` · avisos por ${config.haNotifyService}` : ' · sin servicio de avisos'}` : 'Añade HA_URL y HA_TOKEN al .env' },
			{ id: 'claude', name: 'Claude', ok: integrations.claude(), configured: integrations.claude(), detail: aiBackend() === 'cli' ? `Claude Code (suscripción) · Asistente: ${config.claudeCodeModel} · Resumen: ${config.claudeCodeSummaryModel}` : aiBackend() === 'api' ? `API · Asistente: ${config.assistantModel} · Resumen: ${config.summaryModel}` : 'Añade CLAUDE_CODE_OAUTH_TOKEN al .env (claude setup-token)' },
			{ id: 'telegram', name: 'Telegram', ok: integrations.telegram() && !!config.telegramChatId, configured: integrations.telegram(), detail: integrations.telegram() ? (config.telegramChatId ? 'Bot conectado a tu chat' : 'Falta TELEGRAM_CHAT_ID: escríbele /start al bot') : 'Opcional: TELEGRAM_BOT_TOKEN para avisos y apuntar desde el móvil' },
			{ id: 'proxmox', name: 'Proxmox', ok: integrations.proxmox(), configured: integrations.proxmox(), detail: integrations.proxmox() ? config.pveUrl : 'Añade PROXMOX_URL y el token al .env' },
			{ id: 'maps', name: 'Tráfico en directo', ok: integrations.maps(), configured: integrations.maps(), detail: integrations.maps() ? 'Google Routes API' : 'Opcional: GOOGLE_MAPS_API_KEY para tiempos reales' },
			{ id: 'weather', name: 'Tiempo', ok: true, configured: true, detail: `Open-Meteo · ${here()?.name ?? 'sin lugar'}` }
		],
		theme: getSetting('ui.theme', 'system'),
		lang: uiLang(),
		accent: getSetting('ui.accent', '#D4F23C')
	};
}
