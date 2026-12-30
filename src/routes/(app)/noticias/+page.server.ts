// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { widget } from '#lib/server/cache.ts';
import { news, newsImg } from '#lib/server/integrations/news.ts';

export async function load() {
	const r = await widget(true, '', () => news(120));
	if (r.status !== 'ok') return { news: r, items: [] };
	// La foto, a través del dashboard (firmada); la URL original no hace falta en la página
	const items = r.data.items.map(({ image, ...n }) => ({ ...n, img: newsImg(image) }));
	return { news: r, items };
}
