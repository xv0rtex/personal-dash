// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error, json } from '@sveltejs/kit';
import { integrations } from '#lib/server/config.ts';
import { cachedBrief, newsBrief, type BriefCategory } from '#lib/server/news-brief.ts';
import { errMsg } from '#lib/server/http.ts';

const CATS: BriefCategory[] = ['actualidad', 'ciber', 'all'];

// ?cat=actualidad|ciber|all · ?fresh=1 lo rehace · ?cached=1 solo si ya hay uno (no genera)
export async function GET({ url }) {
	const cat = (CATS.includes(url.searchParams.get('cat') as BriefCategory) ? url.searchParams.get('cat') : 'actualidad') as BriefCategory;
	if (url.searchParams.get('cached')) return json({ brief: cachedBrief(cat) });
	if (!integrations.claude()) error(400, 'Necesita Claude configurado');
	try {
		return json({ brief: await newsBrief(cat, url.searchParams.get('fresh') === '1') });
	} catch (e) {
		error(502, errMsg(e));
	}
}
