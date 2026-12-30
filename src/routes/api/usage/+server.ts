// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Consumo: los precios con los que se estima lo que cuestan la voz y la transcripción.
import { error, json } from '@sveltejs/kit';
import { body, errMsg } from '#lib/server/http.ts';
import { calibrateClaude, claudeWindows, prices, saveClaudeLimits, savePrices, usageMonth } from '#lib/server/usage.ts';

export function GET({ url }) {
	try {
		return json(usageMonth(url.searchParams.get('mes') ?? undefined));
	} catch (e) {
		error(400, errMsg(e));
	}
}

export async function PUT({ request }) {
	const b = await body(request);
	try {
		// Calibrar los límites de Claude con el % que ves en claude.ai · o ponerlos a mano (US$ equivalentes)
		if (b.calibrate && typeof b.calibrate === 'object') {
			const c = b.calibrate as { session?: number | null; week?: number | null; sessionReset?: string | null; weekDay?: number | null; weekTime?: string | null };
			return json(
				calibrateClaude(c.session ?? null, c.week ?? null, {
					session: typeof c.sessionReset === 'string' && c.sessionReset ? c.sessionReset : null,
					weekDay: typeof c.weekDay === 'number' ? c.weekDay : null,
					weekTime: typeof c.weekTime === 'string' && c.weekTime ? c.weekTime : null
				})
			);
		}
		if (b.limits && typeof b.limits === 'object') {
			saveClaudeLimits(b.limits as { session?: number | null; week?: number | null });
			return json(claudeWindows());
		}
		savePrices({
			subscriptionEur: b.subscriptionEur as number,
			usdEur: b.usdEur as number,
			eleven: b.eleven as number,
			stt: b.stt as number,
			openaiTts: b.openaiTts as number
		});
		return json(prices());
	} catch (e) {
		error(400, errMsg(e));
	}
}
