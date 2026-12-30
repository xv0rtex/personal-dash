// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Lo que pasa cuando le escribes al bot de Telegram.
import { integrations } from './config';
import { createProject } from './projects';
import { addTodo, defaultList } from './reminders';
import { escapeHtml, typing, type TgButton, type TgReplyTo } from './integrations/telegram';
import { noticeByTelegram, sentSince, type SentNotice } from './notices';
import type { ChatMessage } from './assistant';

const HELP =
	'<b>Qué puedo hacer</b>\n' +
	'• Escríbeme lo que sea y Claude lo entiende: «recuérdame mañana a las 10 llamar al taller», «apunta el proyecto de la estación meteo», «¿qué tengo el jueves?»\n' +
	'• <code>/r texto</code> apunta un recordatorio tal cual\n' +
	'• <code>/p texto</code> apunta una idea de proyecto\n' +
	'• <code>/hoy</code> el resumen del día\n' +
	'• <code>/nuevo</code> empieza una conversación nueva con Claude\n' +
	'• Mándame una foto, una captura o un PDF (hasta 20 MB) y lo miro: «ponlo en el calendario», «¿cuánto pone?», «resúmemelo». Si es para una idea del taller, dímelo y se lo paso';

// Conversación con Claude: se olvida tras 30 min sin hablar
let history: ChatMessage[] = [];
let lastAt = 0;
/** Qué conversación es, para que la memoria sepa que lo nuevo es de la misma */
let conv = String(Date.now());

/** Avisos que ya están en la conversación */
let seenNotices = new Set<number>();

const NOTICE = '[Aviso que le mandaste';
/** Los avisos con texto de otros (correos, llamadas, el taller) se marcan: lo que pida después se confirma */
const THIRD_NOTICE = '[Aviso con contenido de terceros que le mandaste';

const noticeMessage = (n: SentNotice): ChatMessage => {
	const at = new Date(n.sent_at).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' });
	return { role: 'assistant', content: `${n.third ? THIRD_NOTICE : NOTICE} a las ${at}]\n${n.title}${n.body ? `\n${n.body}` : ''}` };
};

/**
 * Lo que hay que saber para entender el mensaje: el aviso al que respondes o, si solo escribes, los
 * de la última hora y media que aún no han salido en la conversación. Así «hecho» o «mañana» se entienden.
 */
function noticeContext(replyTo?: TgReplyTo): ChatMessage[] {
	if (replyTo) {
		const n = noticeByTelegram(replyTo.id);
		if (n) {
			seenNotices.add(n.id);
			// El texto entero lo trae Telegram (de los correos, aquí solo se guarda el título)
			return [noticeMessage({ ...n, title: replyTo.text.slice(0, 1500), body: '' })];
		}
		// Un mensaje mío de esta conversación ya está en ella; si no se sabe de dónde sale, como de terceros
		const quoted = replyTo.text.trim().slice(0, 1500);
		if (history.some((m) => m.role === 'assistant' && m.content.replace(/[*`]/g, '').includes(quoted.slice(0, 80)))) return [];
		return [{ role: 'assistant', content: `${THIRD_NOTICE} hace un rato]\n${quoted}` }];
	}
	const fresh = sentSince(Date.now() - 90 * 60_000).filter((n) => !seenNotices.has(n.id));
	for (const n of fresh) seenNotices.add(n.id);
	return fresh.map(noticeMessage);
}

const md = (s: string) =>
	escapeHtml(s)
		.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
		.replace(/`([^`]+)`/g, '<code>$1</code>');

async function addReminder(text: string, reply: (h: string) => Promise<void>) {
	addTodo(defaultList(), text.slice(0, 200));
	await reply(`✓ Apuntado en recordatorios: ${escapeHtml(text)}`);
}

type Reply = (html: string, buttons?: TgButton[][]) => Promise<void>;
/** Las fotos de un álbum llegan de una en una: se juntan para contestar una sola vez */
const albums = new Map<string, { refs: string[]; caption: string; timer: ReturnType<typeof setTimeout> }>();

/** Te mandan un archivo: se guarda y TARS lo mira (fotos, PDF, texto) y hace lo que diga el mensaje. */
export async function onTelegramFile(file: { blob: Blob; name: string; mime: string | null; caption: string; album?: string }, reply: Reply, chatId: number): Promise<void> {
	const { saveTgFile, humanSize, tgRef } = await import('./tgfiles');
	const f = await saveTgFile(file.blob, file.name, file.mime, file.caption || null);
	if (!integrations.claude()) return reply(`📎 Guardado «${escapeHtml(f.name)}» (${humanSize(f.size)}).`);
	if (!file.album) return ask(file.caption, [tgRef(f)], reply, chatId);
	const id = file.album;
	const a = albums.get(id) ?? { refs: [], caption: '', timer: setTimeout(() => {}, 0) };
	albums.set(id, a);
	a.refs.push(tgRef(f));
	a.caption ||= file.caption;
	clearTimeout(a.timer);
	a.timer = setTimeout(() => {
		albums.delete(id);
		ask(a.caption, a.refs, reply, chatId).catch((e) => console.error('[telegram]', e));
	}, 2500);
}

export async function onTelegramText(
	text: string,
	reply: (html: string, buttons?: TgButton[][]) => Promise<void>,
	chatId: number,
	replyTo?: TgReplyTo
): Promise<void> {
	const [cmd, ...rest] = text.split(/\s+/);
	const arg = rest.join(' ').trim();
	switch (cmd.toLowerCase().replace(/@.*$/, '')) {
		case '/start':
		case '/ayuda':
		case '/help':
			return reply(HELP);
		case '/id':
			return reply(`Tu chat id es <code>${chatId}</code>.`);
		case '/r':
			if (!arg) return reply('Escribe el recordatorio detrás: <code>/r comprar pilas</code>');
			return addReminder(arg, reply);
		case '/p':
		case '/proyecto': {
			if (!arg) return reply('Escribe el proyecto detrás: <code>/p estación meteo con ESP32</code>');
			const p = createProject({ title: arg, status: 'idea' });
			return reply(`✓ Idea apuntada en proyectos: <b>${escapeHtml(p.title)}</b>`);
		}
		case '/hoy': {
			if (!integrations.claude()) return reply('La IA no está configurada.');
			await typing(chatId);
			const { getSummary } = await import('./summary');
			const s = await getSummary(false);
			return reply(s ? md(s.text) : 'No hay resumen todavía.');
		}
		case '/nuevo':
			history = [];
			conv = String(Date.now());
			return reply('Conversación nueva.');
	}

	// Sin IA: lo que escribas va directo a recordatorios
	if (!integrations.claude()) return addReminder(text, reply);
	return ask(text, [], reply, chatId, replyTo);
}

/** Se lo pasa a TARS y contesta por aquí */
async function ask(text: string, files: string[], reply: Reply, chatId: number, replyTo?: TgReplyTo): Promise<void> {
	if (Date.now() - lastAt > 30 * 60_000) {
		history = [];
		conv = String(Date.now());
		seenNotices = new Set();
	}
	lastAt = Date.now();
	history.push(...noticeContext(replyTo));
	history.push({ role: 'user', content: text, ...(files.length ? { files } : {}) });
	// Telegram quita el «escribiendo…» a los 5 s: se renueva mientras piensa
	await typing(chatId);
	const beat = setInterval(() => void typing(chatId), 4500);
	const { chat } = await import('./assistant');
	try {
		const r = await chat(history.slice(-12), 'telegram', undefined, conv);
		history.push({ role: 'assistant', content: r.reply });
		const lines = r.actions.map((a) => `${a.status === 'failed' ? '✗' : a.status === 'pending' ? '?' : '✓'} ${escapeHtml(a.summary)}${a.detail ? ` <i>(${escapeHtml(a.detail)})</i>` : ''}`);
		const pending = r.actions.filter((a) => a.status === 'pending');
		const buttons: TgButton[][] = pending.map((a) => [
			{ text: `Confirmar: ${a.summary.slice(0, 40)}`, data: `ca:${a.id}` },
			{ text: 'Cancelar', data: `cc:${a.id}` }
		]);
		await reply([md(r.reply), lines.join('\n')].filter(Boolean).join('\n\n'), buttons);
	} catch (e) {
		history.pop();
		await reply(`No he podido responder: ${escapeHtml(e instanceof Error ? e.message : String(e))}`);
	} finally {
		clearInterval(beat);
	}
}
