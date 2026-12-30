// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Modo demo: no hay Claude detrás. Estas son las respuestas de ejemplo que da cada parte.
import type { CliOptions, CliResult } from '../claude';

const SUMMARY =
	'Renueva hoy el abono de transporte\n\nHoy tienes la peluquería **a las 17:00**, en la calle Alfonso I. Lo primero sería renovar el abono, que caduca hoy, y devolver los libros de la biblioteca, que vencían ayer. Si sacas un rato, puedes hacer un examen de otros años de Estadística: es **dentro de 9 días** y te quedan 3 de los 4 pasos. También tienes 4 correos importantes sin leer.';

const REVIEW =
	'Buena semana de hábitos: **las dos sesiones de fuerza hechas** y lectura casi a diario, aunque el sueño se te ha quedado corto tres noches. En el huerto de la terraza ya tienes las jardineras, que era lo que lo tenía parado.\n\n' +
	'Lo que no se mueve: el **álbum de fotos** sigue esperando las de tu tía desde el martes, y la bici de la abuela lleva tres semanas apuntada sin empezar (dijiste que después de los exámenes).\n\n' +
	'La semana que viene manda el **examen de Estadística**: te quedan 3 de 4 pasos y vas justo, así que empieza el lunes por los exámenes de otros años. El miércoles es el día más cargado, con clase, prácticas y club de lectura.';

const CHAT =
	'Esto es una **demo con datos de ejemplo**: aquí no hay ningún Claude conectado, así que no puedo contestarte de verdad. En tu propia instalación, desde este panel puedo mirar tu calendario, tus recordatorios, tus proyectos y tu correo, apuntar y cambiar cosas (con deshacer) y buscar en internet.';

export async function demoClaude<T>(opts: CliOptions): Promise<CliResult<T>> {
	const base = { costUsd: 0, ms: 300, files: [] };
	await new Promise((r) => setTimeout(r, 600));
	if (opts.purpose === 'resumen') return { ...base, text: SUMMARY, data: null };
	if (opts.purpose === 'repaso') return { ...base, text: REVIEW, data: null };
	if (opts.schema && (opts.purpose === 'chat' || opts.purpose === 'telegram' || opts.purpose === 'app')) return { ...base, text: '', data: { reply: CHAT, actions: [], lookups: [] } as T };
	if (opts.mcp) return { ...base, text: CHAT, data: null };
	if (opts.purpose === 'chat_limpio') return { ...base, text: CHAT, data: null };
	if (opts.purpose === 'noticias') {
		// El resumen de la demo son sus primeros titulares, tal cual
		const items = JSON.parse(opts.prompt.slice(opts.prompt.indexOf('['), opts.prompt.lastIndexOf(']') + 1)) as { id: string; titular: string; entradilla?: string }[];
		return { ...base, text: '', data: { points: items.slice(0, 5).map((i) => ({ title: i.titular, text: i.entradilla ?? '', ids: [i.id] })) } as T };
	}
	throw new Error('Esto es una demo: Claude no está conectado');
}
