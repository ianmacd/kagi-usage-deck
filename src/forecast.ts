/**
 * Billing-period maths and projections. Pure: no I/O, so it can be unit tested.
 *
 * Dates are "YYYY-MM-DD" strings on the local calendar. Arithmetic uses day numbers (days since
 * 1970-01-01 of the calendar date), which avoids daylight-saving hour shifts.
 */

import { usagePercent, validDate } from "./usage";

export type BillingPeriod = "yearly" | "monthly";
export const DEFAULT_BILLING_PERIOD: BillingPeriod = "yearly";

/** For this many days after renewal, projections are too noisy to show. */
export const TOO_EARLY_DAYS = 7;

const DAY_MS = 86_400_000;
const pad = (n: number) => String(n).padStart(2, "0");

/** Day number of a "YYYY-MM-DD" date. */
export function dayNumber(date: string): number {
	const [y, m, d] = date.split("-").map(Number);
	return Date.UTC(y, m - 1, d) / DAY_MS;
}

/** "YYYY-MM-DD" of a day number. */
export function dateOf(day: number): string {
	const t = new Date(day * DAY_MS);
	return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

/** Today's date on the local calendar. */
export function localToday(now: Date = new Date()): string {
	return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function toBillingPeriod(value: unknown): BillingPeriod {
	return value === "monthly" ? "monthly" : DEFAULT_BILLING_PERIOD;
}

/**
 * Start of the period that ends at `renewal`: one year or one month earlier. A day that doesn't
 * exist in the earlier month is moved to that month's last day (31 Mar → 28/29 Feb).
 */
export function periodStart(renewal: string, period: BillingPeriod): string | null {
	const date = validDate(renewal);
	if (!date) return null;
	let [y, m, d] = date.split("-").map(Number);
	if (period === "yearly") y -= 1;
	else if (--m === 0) {
		m = 12;
		y -= 1;
	}
	const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
	return `${y}-${pad(m)}-${pad(Math.min(d, lastDay))}`;
}

export type Period = {
	start: string;
	renewal: string;
	lengthDays: number;
	/** Whole days since the period started: 0 on the first day. */
	elapsedDays: number;
	/** Whole days until renewal: 0 on the renewal day. */
	leftDays: number;
	/** elapsedDays / lengthDays: where you should be by today, as a fraction of the limit. */
	elapsedFraction: number;
};

export type PeriodResult = { ok: true; period: Period } | { ok: false; reason: "no-renewal" | "check-period" };

/**
 * The current billing period. "check-period" means today falls outside the period worked out
 * from the renewal date: the reading is stale, or the billing period setting is wrong (for
 * instance Monthly on an annual plan).
 */
export function billingPeriod(renewal: string | null | undefined, period: BillingPeriod, now: Date = new Date()): PeriodResult {
	const r = validDate(renewal);
	const start = r && periodStart(r, period);
	if (!r || !start) return { ok: false, reason: "no-renewal" };
	const today = dayNumber(localToday(now));
	const lengthDays = dayNumber(r) - dayNumber(start);
	const elapsedDays = today - dayNumber(start);
	const leftDays = dayNumber(r) - today;
	if (elapsedDays < 0 || leftDays < 0) return { ok: false, reason: "check-period" };
	return { ok: true, period: { start, renewal: r, lengthDays, elapsedDays, leftDays, elapsedFraction: elapsedDays / lengthDays } };
}

/** When the credit runs out at the current rate. */
export type Exhaustion = {
	date: string;
	/** Days from renewal to exhaustion: positive = credit to spare, negative = runs out early. */
	daysAfterRenewal: number;
};

export type Forecast = Period & {
	usedUsd: number;
	limitUsd: number;
	/** True for the first TOO_EARLY_DAYS days of the period. */
	tooEarly: boolean;
	/** Average spend per day since renewal; null on the first day. */
	avgRate: number | null;
	/** limit / period length: the rate that would use exactly the limit. */
	budgetRate: number;
	/** avgRate / budgetRate (1 = on budget); null when either is unknown. */
	pace: number | null;
	/** Spend at renewal if the average rate holds. */
	projectedUsd: number;
	projectedPct: number;
	/** null when nothing has been spent (it never runs out) or there is no limit. */
	exhaustion: Exhaustion | null;
	/** What can be spent per day from now until renewal without passing the limit. */
	canSpendPerDay: number;
};

/** Rounds away floating-point noise, so exactly 513 days isn't 512.9999. */
const floorDays = (x: number) => Math.floor(x + 1e-9);

export function forecast(period: Period, usedUsd: number, limitUsd: number): Forecast {
	const avgRate = period.elapsedDays > 0 ? usedUsd / period.elapsedDays : null;
	const budgetRate = period.lengthDays > 0 ? limitUsd / period.lengthDays : 0;
	const pace = avgRate !== null && budgetRate > 0 ? avgRate / budgetRate : null;
	const projectedUsd = avgRate === null ? usedUsd : Math.max(usedUsd, avgRate * period.lengthDays);

	let exhaustion: Exhaustion | null = null;
	if (avgRate && limitUsd > 0) {
		const day = dayNumber(period.start) + floorDays(limitUsd / avgRate);
		exhaustion = { date: dateOf(day), daysAfterRenewal: day - dayNumber(period.renewal) };
	}

	const remaining = Math.max(0, limitUsd - usedUsd);
	const canSpendPerDay = period.leftDays > 0 ? remaining / period.leftDays : remaining;

	return {
		...period,
		usedUsd,
		limitUsd,
		tooEarly: period.elapsedDays < TOO_EARLY_DAYS,
		avgRate,
		budgetRate,
		pace,
		projectedUsd,
		projectedPct: usagePercent(projectedUsd, limitUsd),
		exhaustion,
		canSpendPerDay,
	};
}

export type Level = "ok" | "warn" | "crit";
export const DEFAULT_RUNS_OUT_WARN_DAYS = 30;

/**
 * Colour level for the exhaustion date: ok if the credit lasts to renewal, warn if it runs out
 * within `warnDays` of renewal, crit if earlier.
 */
export function runsOutLevel(ex: Exhaustion | null, warnDays: number): Level {
	if (!ex || ex.daysAfterRenewal >= 0) return "ok";
	return -ex.daysAfterRenewal <= warnDays ? "warn" : "crit";
}
