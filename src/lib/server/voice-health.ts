// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Estado del servidor de voz (para Ajustes): si responde y si puede llamarte por teléfono.
import { config, integrations } from './config';
import { voiceAuth } from './voice-sign';

export type VoiceHealth = { reachable: boolean; phone: string | null; outbound: string | null };

export async function voiceHealth(): Promise<VoiceHealth> {
	if (!integrations.call()) return { reachable: false, phone: null, outbound: null };
	const auth = voiceAuth('health');
	try {
		const res = await fetch(`${config.voiceUrl}/health`, { headers: { authorization: auth }, signal: AbortSignal.timeout(3000) });
		const h = (await res.json().catch(() => null)) as { phone?: string; outbound?: string } | null;
		return { reachable: !!h, phone: h?.phone ?? null, outbound: h?.outbound ?? null };
	} catch {
		return { reachable: false, phone: null, outbound: null };
	}
}
