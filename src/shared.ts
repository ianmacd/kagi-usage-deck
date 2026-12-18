import streamDeck from "@elgato/streamdeck";

import { runKagiUsage } from "./kagi-runner";
import { UsageStore } from "./store";

/** The one store every action uses. */
export const store = new UsageStore({
	run: runKagiUsage,
	save: (g) => streamDeck.settings.setGlobalSettings(g as unknown as Parameters<typeof streamDeck.settings.setGlobalSettings>[0]),
	log: streamDeck.logger.createScope("Store"),
});
