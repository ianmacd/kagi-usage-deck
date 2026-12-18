import streamDeck, { action, type KeyDownEvent, type KeyUpEvent } from "@elgato/streamdeck";

import { BURN_MODES, type KagiSettings, resolveSettings } from "../settings";
import { KagiAction } from "./base";

/** Holding the burn-rate key this long refreshes instead of changing the mode. */
export const LONG_PRESS_MS = 500;

/** Spend per day. A short press cycles the mode; a long press refreshes. */
@action({ UUID: "com.ian.kagi-usage.burn-rate" })
export class BurnRateAction extends KagiAction {
	protected readonly kind = "burn-rate";
	private readonly holds = new Map<string, NodeJS.Timeout | "fired">();

	override async onKeyDown(ev: KeyDownEvent<KagiSettings>): Promise<void> {
		const id = ev.action.id;
		const old = this.holds.get(id);
		if (old && old !== "fired") clearTimeout(old);
		this.holds.set(
			id,
			setTimeout(() => {
				this.holds.set(id, "fired");
				void this.refresh(id);
			}, LONG_PRESS_MS),
		);
	}

	override async onKeyUp(ev: KeyUpEvent<KagiSettings>): Promise<void> {
		const id = ev.action.id;
		const hold = this.holds.get(id);
		this.holds.delete(id);
		if (hold === "fired" || hold === undefined) return;
		clearTimeout(hold);

		const key = this.keys.get(id);
		if (!key) return;
		const current = resolveSettings(key.settings).burnMode;
		const burnMode = BURN_MODES[(BURN_MODES.indexOf(current) + 1) % BURN_MODES.length];
		key.settings = { ...key.settings, burnMode };
		streamDeck.logger.debug(`Burn rate ${id}: mode ${burnMode}`);
		await this.draw(id);
		await ev.action.setSettings(key.settings);
	}
}

/** When the credit runs out at the average rate since renewal. */
@action({ UUID: "com.ian.kagi-usage.runs-out" })
export class RunsOutAction extends KagiAction {
	protected readonly kind = "runs-out";
}

/** Projected spend and percentage at renewal. */
@action({ UUID: "com.ian.kagi-usage.by-renewal" })
export class ByRenewalAction extends KagiAction {
	protected readonly kind = "by-renewal";
}

/** Spend over the period, actual and projected, against the limit. */
@action({ UUID: "com.ian.kagi-usage.forecast" })
export class ForecastChartAction extends KagiAction {
	protected readonly kind = "forecast";
}

/** Daily spend over the last 30 days, from the history. */
@action({ UUID: "com.ian.kagi-usage.sparkline" })
export class SparklineAction extends KagiAction {
	protected readonly kind = "sparkline";
}
