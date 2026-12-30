// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { cerebroReady } from '#lib/server/cerebro.ts';
import { config, integrations } from '#lib/server/config.ts';
import { isConnected } from '#lib/server/integrations/google.ts';
import { localParts } from '#lib/time.ts';
import { macPaired } from '#lib/server/sync.ts';
import { mailEnabled } from '#lib/server/mail.ts';
import { unreadCount } from '#lib/server/notices.ts';
import { features } from '#lib/server/features.ts';
import { redirect } from '@sveltejs/kit';
import { getSetting } from '#lib/server/db.ts';

export async function load({ cookies }) {
	// Instalación recién hecha: primero la bienvenida (elegir funciones y comprobar conexiones)
	if (getSetting('setup.done', '') === '') redirect(303, '/bienvenida');
	const on = features();
	return {
		// Lo que está encendido en Ajustes › Funciones
		features: on,
		// El ojo de Gastos: así ya llega oculto desde el servidor, sin que se vean las cantidades al cargar
		hideMoney: cookies.get('vida_ocultar') === '1',
		today: localParts().date,
		/** Avisos sin leer (la campana) */
		unread: unreadCount(),
		demo: config.demo,
		/** Cómo te llamas (USER_NAME), para saludarte */
		owner: config.userName,
		flags: {
			claude: integrations.claude(),
			google: integrations.google() && isConnected(),
			ha: integrations.ha(),
			voice: integrations.voice(),
			call: on.llamadas && integrations.call(),
			// La voz de TARS (servidor de voz) para leer cosas en alto, como el resumen de noticias
			tts: integrations.call(),
			gastos: on.gastos && integrations.gastos(),
			mail: on.correo && mailEnabled(),
			// El cerebro (vault de Obsidian), si está montado
			cerebro: on.cerebro && cerebroReady(),
			// Hay un Mac vinculado por Syncthing: se enseñan los botones «Al Mac»
			mac: on.mac && (await macPaired())
		}
	};
}
