import streamDeck from "@elgato/streamdeck";

import { KagiUsageAction } from "./actions/kagi-usage";

streamDeck.logger.setLevel("info");

streamDeck.actions.registerAction(new KagiUsageAction());

streamDeck.connect();
