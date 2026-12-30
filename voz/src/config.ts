// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Configuración desde variables de entorno. Lo opcional devuelve '' o un valor por defecto.
const str = (k: string, d = '') => (process.env[k] ?? d).trim();
const num = (k: string, d: number) => {
	const v = Number(process.env[k]);
	return process.env[k] && Number.isFinite(v) ? v : d;
};

export const config = {
	port: num('PORT', 8790),
	host: str('HOST', '0.0.0.0'),
	dataDir: str('DATA_DIR', './data'),
	timezone: str('TZ', 'Europe/Madrid'),

	/** Secreto compartido con el dashboard: firma los billetes de llamada y abre su MCP */
	secret: str('VOICE_SECRET'),
	/** Origen del dashboard (el navegador abre el WebSocket desde ahí) */
	allowedOrigin: str('ALLOWED_ORIGIN').replace(/\/$/, ''),
	/** MCP del dashboard, p. ej. https://dash.example.com/api/mcp */
	mcpUrl: str('DASH_MCP_URL'),

	userName: str('USER_NAME', 'tu usuario'),
	/** Una frase sobre ti: «estudia Enfermería y vive en Gijón» */
	userAbout: str('USER_ABOUT'),
	/** Nombres propios que dices a menudo, para que se transcriban bien */
	vocabulary: str('VOCABULARY'),
	maxCallMinutes: num('MAX_CALL_MINUTES', 30),
	idleMinutes: num('IDLE_MINUTES', 5),

	// Claude Code
	claudeBin: str('CLAUDE_BIN', 'claude'),
	claudeToken: str('CLAUDE_CODE_OAUTH_TOKEN'),
	// Tus llamadas: haiku responde bastante antes; sonnet es más listo pero más lento
	claudeModel: str('CLAUDE_MODEL', 'haiku'),
	// Llamadas en tu nombre a otros (reservas, recados): aquí manda acertar
	claudeAgentModel: str('CLAUDE_AGENT_MODEL', 'sonnet'),
	claudeHome: str('CLAUDE_HOME'),

	// OpenAI (voz → texto)
	openaiKey: str('OPENAI_API_KEY'),
	openaiModel: str('OPENAI_TRANSCRIBE_MODEL', 'gpt-4o-mini-transcribe'),
	openaiApi: str('OPENAI_API_BASE', 'https://api.openai.com/v1').replace(/\/$/, ''),
	// Transcribir mientras hablas (OpenAI Realtime). STT_LIVE=off para volver a frase a frase.
	sttLive: str('STT_LIVE', 'on') !== 'off',
	// Por defecto, conversación normal: te escucha siempre y le puedes interrumpir hablando.
	// VOICE_TURNS=on: por turnos, como un walkie (pitido → hablas → pitido → Claude contesta
	// sin escucharte mientras habla).
	voiceTurns: str('VOICE_TURNS', 'off') === 'on',
	// Silencio que da por terminada tu frase en el modo por turnos (ms)
	turnEndSilenceMs: Number(process.env.TURN_END_SILENCE_MS) || 1300,
	realtimeModel: str('OPENAI_REALTIME_MODEL', 'gpt-4o-mini-transcribe'),
	realtimeUrl: str('OPENAI_REALTIME_URL') || `${str('OPENAI_API_BASE', 'https://api.openai.com/v1').replace(/\/$/, '').replace(/^http/, 'ws')}/realtime?intent=transcription`,

	// ElevenLabs (texto → voz)
	elevenKey: str('ELEVENLABS_API_KEY'),
	elevenVoice: str('ELEVENLABS_VOICE_ID'),
	elevenModel: str('ELEVENLABS_MODEL', 'eleven_flash_v2_5'),
	elevenApi: str('ELEVENLABS_API_BASE', 'https://api.elevenlabs.io').replace(/\/$/, ''),
	// Voz de respaldo si ElevenLabs falla (sin créditos, caído…): OpenAI
	ttsFallback: str('TTS_FALLBACK', 'openai') !== 'off',
	openaiTtsModel: str('OPENAI_TTS_MODEL', 'gpt-4o-mini-tts'),
	openaiTtsVoice: str('OPENAI_TTS_VOICE', 'onyx'),

	// Twilio (llamadas de teléfono). Sin esto, el teléfono queda desactivado.
	twilioPort: num('TWILIO_PORT', 8791),
	/** Dirección pública con la que Twilio llega a este servicio, p. ej. https://voz.example.com */
	twilioPublicUrl: str('TWILIO_PUBLIC_URL').replace(/\/$/, ''),
	twilioAccountSid: str('TWILIO_ACCOUNT_SID'),
	twilioAuthToken: str('TWILIO_AUTH_TOKEN'),
	/** Tus números (separados por comas): al primero te llama Claude. Para entrar, PIN como cualquiera */
	twilioOwners: str('TWILIO_OWNER_NUMBERS')
		.split(',')
		.map((n) => normalizePhone(n))
		.filter(Boolean),
	/** PIN para llamar, también desde tus números. Vacío = no se puede llamar (Claude a ti, sí). */
	twilioPin: str('TWILIO_PIN'),
	/** Tu número de Twilio (desde el que te llama Claude), p. ej. +34919000000 */
	twilioNumber: normalizePhone(str('TWILIO_NUMBER')),
	/** Llamadas salientes como mucho por hora (por si algo se descontrola); 0 = sin tope. Lo de Ajustes › Llamadas manda. */
	outboundPerHour: num('OUTBOUND_PER_HOUR', 6),
	twilioApi: str('TWILIO_API_BASE', 'https://api.twilio.com').replace(/\/$/, '')
};

export function normalizePhone(n: string): string {
	const d = n.replace(/[\s\-().]/g, '');
	if (!d) return '';
	if (d.startsWith('00')) return `+${d.slice(2)}`;
	return d;
}

/** Qué falta para el teléfono, o null si está desactivado (no hay nada de Twilio). */
export function twilioMissing(): string[] | null {
	const any = config.twilioAccountSid || config.twilioAuthToken;
	if (!any) return null;
	const out: string[] = [];
	if (!/^https:\/\//.test(config.twilioPublicUrl)) out.push('TWILIO_PUBLIC_URL (https://…)');
	if (!/^AC[0-9a-f]{32}$/i.test(config.twilioAccountSid)) out.push('TWILIO_ACCOUNT_SID');
	if (config.twilioAuthToken.length < 32) out.push('TWILIO_AUTH_TOKEN');
	if (!config.twilioOwners.length && !config.twilioPin) out.push('TWILIO_OWNER_NUMBERS o TWILIO_PIN');
	if (config.twilioPin && !/^\d{4,12}$/.test(config.twilioPin)) out.push('TWILIO_PIN (de 4 a 12 cifras)');
	return out;
}

/** Qué falta para que Claude pueda llamarte (además de lo de Twilio). */
export function outboundMissing(): string[] {
	const t = twilioMissing();
	if (t === null) return ['TWILIO_ACCOUNT_SID y TWILIO_AUTH_TOKEN'];
	const out = [...t];
	if (!/^\+\d{8,15}$/.test(config.twilioNumber)) out.push('TWILIO_NUMBER (tu número de Twilio, +34…)');
	if (!config.twilioOwners.length) out.push('TWILIO_OWNER_NUMBERS (tu móvil)');
	return out;
}

process.env.TZ = config.timezone;

export function missingConfig(): string[] {
	const out: string[] = [];
	if (config.secret.length < 24) out.push('VOICE_SECRET (mínimo 24 caracteres)');
	if (!config.allowedOrigin) out.push('ALLOWED_ORIGIN');
	if (!config.mcpUrl) out.push('DASH_MCP_URL');
	if (!config.openaiKey) out.push('OPENAI_API_KEY');
	if (!config.elevenKey) out.push('ELEVENLABS_API_KEY');
	return out;
}
