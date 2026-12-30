// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Modo demo: una bandeja de correo de ejemplo (dos cuentas), ya clasificada.
import type { MailItem, MailMessage } from '../mail';
import type { Label } from '../mail-labels';

type Demo = { n: number; account: number; from: [string, string]; subject: string; hoursAgo: number; seen: boolean; flagged?: boolean; label: Omit<Label, 'source'>; text: string };

const L = (priority: Label['priority'], category: string, reason: string, action: string | null = null, dueIn: number | null = null) =>
	({ important: priority === 'urgent' || priority === 'important', priority, category: category as Label['category'], reason, action, due: dueIn === null ? null : new Date(Date.now() + dueIn * 86_400_000).toISOString().slice(0, 10) }) satisfies Omit<Label, 'source'>;

const MAILS: Demo[] = [
	{ n: 1, account: 1, from: ['Sede electrónica', 'avisos@sede.example'], subject: 'Tiene una notificación pendiente en su buzón electrónico', hoursAgo: 2, seen: false, label: L('urgent', 'tramites', 'Notificación oficial con plazo', 'Entra en la sede y ábrela antes de que venza', 6), text: 'Le informamos de que tiene una notificación disponible en su Dirección Electrónica Habilitada. Dispone de 10 días naturales para acceder a su contenido.\n\nEste es un correo de ejemplo de la demo.' },
	{ n: 2, account: 2, from: ['Marta Vidal', 'marta@libreria.example'], subject: 'Club de lectura: necesito tu visto bueno antes del jueves', hoursAgo: 4, seen: false, label: L('important', 'trabajo', 'Te pide una decisión con fecha', 'Revisa la propuesta y contéstale', 2), text: 'Hola,\n\nTe adjunto la propuesta final para el club de lectura de primavera. Si te parece bien, mando el cartel a imprimir el jueves. ¿Puedes echarle un ojo, sobre todo a las fechas?\n\nGracias,\nMarta' },
	{ n: 3, account: 1, from: ['Trenes del Este', 'billetes@trenes.example'], subject: 'Tus billetes Zaragoza – Granada', hoursAgo: 9, seen: true, flagged: true, label: L('important', 'viajes', 'Billetes de un viaje próximo', 'Guarda el PDF o añádelo al Wallet'), text: 'Gracias por tu compra. Localizador: DEMO42.\n\nIda: sábado, 08:40 – 13:05. Coche 5, asiento 7A.\nVuelta: domingo, 16:15 – 20:40. Coche 3, asiento 12C.' },
	{ n: 4, account: 1, from: ['Ticketera', 'entradas@ticketera.example'], subject: 'Preventa exclusiva: mañana a las 10:00', hoursAgo: 12, seen: false, label: L('important', 'entradas', 'Preventa con hora de inicio', 'Si quieres entradas, entra mañana a las 10:00', 1), text: 'Mañana a las 10:00 se abre la preventa para suscriptores de la gira de primavera. Aforo limitado: máximo 4 entradas por persona.' },
	{ n: 5, account: 1, from: ['Paquetería', 'envios@paquetes.example'], subject: 'Tu paquete llega mañana', hoursAgo: 20, seen: true, label: L('normal', 'envios', 'Aviso de entrega'), text: 'Tu envío con número DM0000000001ES está en reparto. Entrega prevista: mañana entre las 9:00 y las 14:00.' },
	{ n: 6, account: 2, from: ['Administración', 'administracion@libreria.example'], subject: 'Recordatorio: apunta tus turnos del mes', hoursAgo: 26, seen: false, label: L('important', 'trabajo', 'Tarea con fecha de cierre', 'Apunta tus turnos antes del viernes', 3), text: 'Recuerda que el viernes se cierran los turnos del mes. Revisa que estén todos los tuyos.' },
	{ n: 7, account: 1, from: ['Compañía de la luz', 'facturas@luz.example'], subject: 'Ya tienes disponible tu factura del mes', hoursAgo: 30, seen: true, label: L('normal', 'facturas', 'Factura domiciliada, sin nada que hacer'), text: 'Importe: 23,40 €. Se cargará en tu cuenta el día 5. Puedes descargarla desde tu área de clientes.' },
	{ n: 8, account: 1, from: ['Lucía', 'lucia@correo.example'], subject: 'Fotos del finde', hoursAgo: 40, seen: true, label: L('normal', 'personal', 'Mensaje personal'), text: '¡Te paso el enlace con las fotos de la excursión! La del mirador ha quedado genial. ¿Repetimos el mes que viene?' },
	{ n: 9, account: 1, from: ['Tienda de música', 'ofertas@musica.example'], subject: '-30 % en cuerdas y púas solo este fin de semana', hoursAgo: 44, seen: true, label: L('low', 'promociones', 'Publicidad'), text: 'Aprovecha nuestros descuentos de temporada.' },
	{ n: 10, account: 2, from: ['Distribuidora de libros', 'boletin@distribuidora.example'], subject: 'Novedades del mes', hoursAgo: 52, seen: true, label: L('low', 'boletines', 'Boletín'), text: 'Este mes: doce novelas, cuatro ensayos y una colección nueva de cómic infantil.' },
	{ n: 11, account: 1, from: ['Campus virtual', 'campus@universidad.example'], subject: 'Nueva nota publicada: Ecología', hoursAgo: 60, seen: true, label: L('normal', 'notificaciones', 'Aviso del campus'), text: 'Ya puedes consultar la nota de la primera práctica de Ecología en el campus virtual.' },
	{ n: 12, account: 2, from: ['Dani Soler', 'dani@libreria.example'], subject: 'Re: comida el jueves', hoursAgo: 70, seen: true, label: L('normal', 'trabajo', 'Conversación entre compañeros'), text: 'Perfecto, reservo a las 14:00 en el de siempre.' }
];

export const DEMO_ACCOUNTS = [
	{ name: 'Personal', email: 'alex@correo.example', color: '#2f3bd9' },
	{ name: 'Trabajo', email: 'alex@libreria.example', color: '#d2401f' }
];

const ref = (d: Demo) => `${d.account}.SU5CT1g.${d.n}`;
const iso = (d: Demo) => new Date(Date.now() - d.hoursAgo * 3_600_000).toISOString();
const toItem = (d: Demo): MailItem => ({
	ref: ref(d),
	account: d.account,
	from: { name: d.from[0], address: d.from[1] },
	subject: d.subject,
	date: iso(d),
	seen: d.seen,
	flagged: !!d.flagged,
	attachments: d.n === 2 || d.n === 3,
	mid: `demo${d.n}`,
	label: { ...d.label, source: 'ai' }
});

export function demoMailList(opts: { account?: number; unread?: boolean; q?: string; limit?: number }): MailItem[] {
	const q = (opts.q ?? '').toLowerCase();
	return MAILS.filter((d) => (!opts.account || d.account === opts.account) && (!opts.unread || !d.seen) && (!q || `${d.subject} ${d.from[0]} ${d.text}`.toLowerCase().includes(q)))
		.map(toItem)
		.slice(0, opts.limit ?? 40);
}

export const demoUnread = () => [1, 2].map((account) => ({ account, unread: MAILS.filter((d) => d.account === account && !d.seen).length }));

export function demoMessage(r: string): (MailMessage & { html: string | null; files: never[] }) | null {
	const d = MAILS.find((x) => ref(x) === r);
	if (!d) return null;
	const acc = DEMO_ACCOUNTS[d.account - 1];
	return {
		ref: r,
		account: d.account,
		subject: d.subject,
		from: d.from[0],
		fromAddress: d.from[1],
		to: acc.email,
		cc: '',
		date: iso(d),
		seen: true,
		flagged: !!d.flagged,
		hasHtml: false,
		remoteImages: false,
		mid: `demo${d.n}`,
		label: { ...d.label, source: 'ai' },
		attachments: [],
		text: d.text,
		html: null,
		files: []
	};
}
