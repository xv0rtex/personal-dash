// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { createHmac, randomBytes } from 'node:crypto';
import Parser from 'rss-parser';
import { db, getSetting, setSetting } from '../db';
import { cached } from '../cache';

export type Feed = { id: number; name: string; url: string; category: string; enabled: number };
export type NewsItem = {
	id: string;
	source: string;
	category: string;
	title: string;
	link: string;
	date: string | null;
	/** Entradilla (para el resumen y la portada) */
	snippet?: string;
	/** La foto de la noticia (la del feed), si la trae */
	image?: string | null;
};

type RawItem = Parser.Item & {
	'media:content'?: unknown;
	'media:thumbnail'?: unknown;
	'media:group'?: unknown;
	'content:encoded'?: string;
	enclosure?: { url?: string; type?: string };
};

const parser: Parser<object, RawItem> = new Parser({
	timeout: 10_000,
	headers: { 'user-agent': 'vida-dashboard/1.0 (+RSS)' },
	customFields: { item: [['media:content', 'media:content', { keepArray: true }], ['media:thumbnail', 'media:thumbnail'], ['media:group', 'media:group'], ['content:encoded', 'content:encoded']] }
});

const IMG_EXT = /\.(jpe?g|png|webp|gif|avif)(\?|$)/i;

/** La URL de un nodo media:* (xml2js lo deja como { $: { url, medium, type, width } }) */
function mediaUrls(node: unknown): { url: string; width: number; image: boolean }[] {
	const list = Array.isArray(node) ? node : node ? [node] : [];
	const out: { url: string; width: number; image: boolean }[] = [];
	for (const n of list) {
		const a = (n as { $?: Record<string, string> })?.$ ?? (n as Record<string, string>);
		if (!a || typeof a !== 'object') continue;
		const url = a.url;
		if (typeof url !== 'string' || !/^https?:\/\//.test(url)) continue;
		const image = a.medium === 'image' || /^image\//.test(a.type ?? '') || IMG_EXT.test(url);
		out.push({ url, width: Number(a.width) || 0, image });
	}
	return out;
}

/** La foto de una noticia: media:content (la más grande), media:thumbnail, enclosure o la primera <img> */
function pickImage(it: RawItem): string | null {
	const group = (it['media:group'] as { 'media:content'?: unknown } | undefined)?.['media:content'];
	const media = [...mediaUrls(it['media:content']), ...mediaUrls(group)].filter((m) => m.image).sort((a, b) => b.width - a.width);
	if (media[0]) return media[0].url;
	const thumb = mediaUrls(it['media:thumbnail'])[0];
	if (thumb) return thumb.url;
	const enc = it.enclosure;
	if (enc?.url && /^https?:\/\//.test(enc.url) && (/^image\//.test(enc.type ?? '') || IMG_EXT.test(enc.url))) return enc.url;
	const html = it['content:encoded'] ?? it.content ?? '';
	const img = html.match(/<img[^>]+src=["'](https?:\/\/[^"']+)["']/i)?.[1];
	return img ? img.replace(/&amp;/g, '&') : null;
}

export const listFeeds = () => db.prepare('SELECT * FROM feeds ORDER BY category, name').all() as Feed[];

async function readFeed(f: Feed): Promise<NewsItem[]> {
	return cached(`news:${f.id}`, 15 * 60_000, async () => {
		const feed = await parser.parseURL(f.url);
		return (feed.items ?? []).slice(0, 25).map((it, i) => ({
			id: `${f.id}:${it.guid ?? it.link ?? i}`,
			source: f.name,
			category: f.category,
			title: (it.title ?? '').replace(/\s+/g, ' ').trim(),
			// Solo enlaces web: el feed lo escribe otro
			link: /^https?:\/\//i.test(it.link ?? '') ? it.link! : '',
			date: it.isoDate ?? (it.pubDate ? new Date(it.pubDate).toISOString() : null),
			snippet: (it.contentSnippet ?? it.summary ?? '').replace(/\s+/g, ' ').trim().slice(0, 280),
			image: pickImage(it)
		}));
	});
}

export async function news(limit = 40): Promise<{ items: NewsItem[]; failed: string[] }> {
	const feeds = listFeeds().filter((f) => f.enabled);
	const results = await Promise.allSettled(feeds.map(readFeed));
	const failed: string[] = [];
	const items: NewsItem[] = [];
	results.forEach((r, i) => {
		if (r.status === 'fulfilled') items.push(...r.value);
		else failed.push(feeds[i].name);
	});
	items.sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));
	// Intercalamos para que una sola fuente no acapare los primeros puestos
	const perSource = new Map<string, number>();
	const balanced = items.filter((it) => {
		const n = (perSource.get(it.source) ?? 0) + 1;
		perSource.set(it.source, n);
		return n <= 8;
	});
	return { items: balanced.filter((i) => i.title && i.link).slice(0, limit), failed };
}

// ---- Fotos de las noticias ----------------------------------------------------------------------
// La web no carga imágenes de fuera (CSP: img-src 'self'), así que las sirve el dashboard: /api/news/img.
// La URL va firmada para que ese endpoint no sea un proxy abierto: solo baja fotos que salieron de tus feeds.


function imgKey(): string {
	let k = getSetting('news.imgKey');
	if (!k) {
		k = randomBytes(32).toString('base64url');
		setSetting('news.imgKey', k);
	}
	return k;
}

export const imgSig = (url: string) => createHmac('sha256', imgKey()).update(url).digest('base64url').slice(0, 32);

/** La dirección de la foto a través del dashboard (o null si no hay) */
export const newsImg = (url: string | null | undefined): string | null => (url ? `/api/news/img?u=${encodeURIComponent(url)}&s=${imgSig(url)}` : null);
