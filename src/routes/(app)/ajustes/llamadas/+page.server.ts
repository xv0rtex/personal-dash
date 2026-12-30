// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { callsEnabled, morningCall, nextWake, recentCalls, upcomingCalls, voiceModel, voicePerHour, voiceRecordDays } from '#lib/server/calls.ts';
import { config } from '#lib/server/config.ts';
import { recentAgentCalls } from '#lib/server/agentcalls.ts';
import { voiceHealth } from '#lib/server/voice-health.ts';
import { integrations } from '#lib/server/config.ts';
import { alexaInstalled, speakerDevices } from '#lib/server/speaker.ts';
import { bedroomSpeaker, wakeHome } from '#lib/server/wake-speaker.ts';
import { followSettings, pendingFollowups } from '#lib/server/followups.ts';

export async function load() {
	const ha = integrations.ha();
	const [alexa, speakers] = ha ? await Promise.all([alexaInstalled(), speakerDevices().catch(() => [])]) : [false, []];
	return {
		home: { speaker: bedroomSpeaker(), enabled: wakeHome().enabled, ha, alexa, speakers },
		enabled: callsEnabled(),
		health: callsEnabled() ? await voiceHealth() : null,
		morning: morningCall(),
		followups: { ...followSettings(), next: pendingFollowups(5) },
		wake: nextWake() ?? null,
		origin: config.origin,
		model: voiceModel(),
		recordDays: voiceRecordDays(),
		perHour: voicePerHour(),
		upcoming: upcomingCalls(),
		recent: recentCalls(8),
		agentCalls: recentAgentCalls(8)
	};
}
