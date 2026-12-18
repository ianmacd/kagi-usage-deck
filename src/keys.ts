/**
 * Turns the shared reading, a key's settings and the date into the key's image. Pure, so every
 * action's output can be tested and previewed without Stream Deck.
 */

import { type BillingPeriod, billingPeriod, type Forecast, forecast, localToday, runsOutLevel, TOO_EARLY_DAYS } from "./forecast";
import { dailySpend, type DayReading, SPARKLINE_MIN_DAYS, sparkline, windowRate } from "./history";
import { renderKeySvg } from "./render";
import { type Notice, renderBurnRateSvg, renderByRenewalSvg, renderChartSvg, renderRunsOutSvg, renderSparklineSvg } from "./render-forecast";
import type { LastGood, ResolvedSettings } from "./settings";
import { THEMES } from "./svg";
import { daysUntil } from "./usage";

export type ActionKind = "usage" | "burn-rate" | "runs-out" | "by-renewal" | "forecast" | "sparkline";

/** The shared state a key is drawn from. */
export type KeyData = {
	lastGood: LastGood | undefined;
	history: DayReading[];
	failed: boolean;
	updating: boolean;
	billing: BillingPeriod;
};

type Derived = {
	forecast: Forecast | null;
	/** Why there's no forecast; or "too-early" while there's one that's too noisy to show. */
	notice: Notice | undefined;
	/** Daily spend from the history, with the period start's $0 when known. */
	spend: () => Map<string, number>;
};

function derive(data: KeyData, now: Date): Derived {
	const lg = data.lastGood;
	if (!lg) {
		return { forecast: null, notice: { kind: data.failed ? "no-data" : "loading" }, spend: () => dailySpend(data.history) };
	}
	const p = billingPeriod(lg.nextRenewal, data.billing, now);
	if (!p.ok) return { forecast: null, notice: { kind: p.reason }, spend: () => dailySpend(data.history) };
	const f = forecast(p.period, lg.usedUsd, lg.limitUsd);
	const notice: Notice | undefined = f.tooEarly ? { kind: "too-early", elapsedDays: f.elapsedDays, needDays: TOO_EARLY_DAYS } : undefined;
	return { forecast: f, notice, spend: () => dailySpend(data.history, p.period.start) };
}

export function renderAction(kind: ActionKind, s: ResolvedSettings, data: KeyData, now: Date = new Date()): string {
	const theme = THEMES[s.background];
	const status = { updating: data.updating, failed: data.failed };
	const thresholds = { warnPct: s.warnPct, critPct: s.critPct };
	const d = derive(data, now);
	const f = d.forecast;
	// A missing reading or period comes first; "too early" only matters for projections.
	const blocking: Notice | undefined = f ? undefined : d.notice;
	const projectionNotice = blocking ?? d.notice;

	switch (kind) {
		case "usage": {
			const lg = data.lastGood;
			const common = { updating: data.updating, background: s.background, paceFraction: f?.elapsedFraction ?? null };
			if (data.failed) return renderKeySvg({ ...common, kind: "error", thresholds, last: lg && { usedUsd: lg.usedUsd, percent: lg.percent } });
			if (lg) return renderKeySvg({ ...common, kind: "ok", usedUsd: lg.usedUsd, percent: lg.percent, daysLeft: daysUntil(lg.nextRenewal, now), thresholds });
			return renderKeySvg({ ...common, kind: "loading" });
		}

		case "burn-rate": {
			const budgetRate = f?.budgetRate ?? null;
			const canSpend = f?.canSpendPerDay ?? null;
			const base = { theme, status, mode: s.burnMode, thresholds, budgetRate, canSpend };
			if (s.burnMode === "avg") {
				return renderBurnRateSvg({ ...base, rate: projectionNotice ? null : (f?.avgRate ?? null), notice: projectionNotice });
			}
			if (!data.lastGood) return renderBurnRateSvg({ ...base, rate: null, notice: d.notice });
			const days = s.burnMode === "7d" ? 7 : 30;
			const w = windowRate(d.spend(), localToday(now), days);
			const notice: Notice | undefined = w.rate === null ? { kind: "collecting", haveDays: w.coveredDays, needDays: days } : undefined;
			return renderBurnRateSvg({ ...base, rate: w.rate, notice });
		}

		case "runs-out":
			return renderRunsOutSvg({ theme, status, notice: projectionNotice, forecast: f ?? undefined, level: f ? runsOutLevel(f.exhaustion, s.warnDays) : undefined });

		case "by-renewal":
			return renderByRenewalSvg({ theme, status, thresholds, notice: projectionNotice, forecast: f ?? undefined });

		case "forecast":
			return renderChartSvg({ theme, status, thresholds, notice: projectionNotice, forecast: f ?? undefined });

		case "sparkline": {
			if (!data.lastGood) return renderSparklineSvg({ theme, status, notice: d.notice, budgetRate: null });
			const sp = sparkline(d.spend(), localToday(now));
			const notice: Notice | undefined = sp.collecting ? { kind: "collecting", haveDays: sp.coveredDays, needDays: SPARKLINE_MIN_DAYS } : undefined;
			return renderSparklineSvg({ theme, status, notice, values: sp.values, budgetRate: f?.budgetRate ?? null });
		}
	}
}
