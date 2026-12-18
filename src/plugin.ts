import streamDeck from "@elgato/streamdeck";

import { BurnRateAction, ByRenewalAction, ForecastChartAction, RunsOutAction, SparklineAction } from "./actions/forecast-keys";
import { KagiUsageAction } from "./actions/kagi-usage";
import { store } from "./shared";
import type { GlobalSettings } from "./store";

streamDeck.logger.setLevel("info");

for (const a of [new KagiUsageAction(), new BurnRateAction(), new RunsOutAction(), new ByRenewalAction(), new ForecastChartAction(), new SparklineAction()]) {
	streamDeck.actions.registerAction(a);
}

// Only the Property Inspector's changes arrive here: the billing period.
streamDeck.settings.onDidReceiveGlobalSettings((ev) => store.onGlobalSettings(ev.settings as GlobalSettings));

await streamDeck.connect();
store.load(await loadGlobalSettings());

/** The saved state. Tries a few times, since starting empty would overwrite the history. */
async function loadGlobalSettings(): Promise<GlobalSettings> {
	for (let attempt = 1; ; attempt++) {
		try {
			return (await streamDeck.settings.getGlobalSettings()) as GlobalSettings;
		} catch (e) {
			streamDeck.logger.error(`Loading global settings failed (attempt ${attempt}): ${(e as Error).message}`);
			if (attempt === 3) return {};
			await new Promise((r) => setTimeout(r, 2000));
		}
	}
}
