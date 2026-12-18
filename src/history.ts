/**
 * Daily history of `used_usd` and the rates worked out from it. Pure, so it can be unit tested.
 *
 * One reading is kept per local calendar day (the last one of the day). Daily spend is the
 * difference between consecutive days' readings; a short gap (the PC was off) is spread evenly
 * over the missed days. A longer gap is left uncovered, so that a history that starts part-way
 * through a period doesn't pass for days of data. Usage drops back at renewal, which is handled in two ways:
 * - with a known period start, usage was $0 at the end of the day before it;
 * - otherwise a drop in usage counts as a reset, and the new reading is all new spend.
 */

import { dateOf, dayNumber } from "./forecast";
import { validDate } from "./usage";

export type DayReading = { d: string; u: number };

/** Readings older than this many days are dropped: enough for a full year plus some. */
export const HISTORY_CAP_DAYS = 400;
/** Days shown on the sparkline. */
export const SPARKLINE_DAYS = 30;
/** Days of history needed before the sparkline is drawn. */
export const SPARKLINE_MIN_DAYS = 7;

/** Gaps between readings up to this many days are filled in evenly; longer ones are left uncovered. */
export const MAX_GAP_DAYS = 7;

/** A drop smaller than this is rounding, not a renewal. */
const RESET_TOLERANCE = 0.005;

/** Keeps only well-formed readings, one per day, sorted by date. */
export function sanitiseHistory(value: unknown): DayReading[] {
	if (!Array.isArray(value)) return [];
	const byDay = new Map<string, number>();
	for (const r of value) {
		if (typeof r !== "object" || r === null) continue;
		const { d, u } = r as Record<string, unknown>;
		const date = validDate(d);
		if (date && typeof u === "number" && Number.isFinite(u) && u >= 0) byDay.set(date, u);
	}
	return [...byDay].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([d, u]) => ({ d, u }));
}

/** Adds or replaces the reading for `date` and drops readings more than `capDays` old. */
export function recordReading(history: DayReading[], date: string, usedUsd: number, capDays = HISTORY_CAP_DAYS): DayReading[] {
	const oldest = dayNumber(date) - capDays + 1;
	const kept = history.filter((r) => r.d !== date && dayNumber(r.d) >= oldest);
	return sanitiseHistory([...kept, { d: date, u: usedUsd }]);
}

/**
 * Spend per day, for every day the history covers. The first reading's own day isn't covered
 * (there's nothing before it to compare with), unless the period start says usage was $0 then.
 */
export function dailySpend(history: DayReading[], periodStart: string | null = null): Map<string, number> {
	type Point = { day: number; u: number; virtual: boolean };
	const points: Point[] = history.map((r) => ({ day: dayNumber(r.d), u: r.u, virtual: false }));
	if (periodStart) {
		// End of the day before the period started: usage for the new period was $0.
		points.push({ day: dayNumber(periodStart) - 1, u: 0, virtual: true });
		// On the same day, the old period's last reading comes before the $0 point.
		points.sort((a, b) => a.day - b.day || Number(a.virtual) - Number(b.virtual));
	}

	const spend = new Map<string, number>();
	for (let i = 1; i < points.length; i++) {
		const a = points[i - 1];
		const b = points[i];
		const span = b.day - a.day;
		if (span <= 0 || span > MAX_GAP_DAYS) continue;
		// Old-period reading → $0 point: the old period's last days are unknown.
		if (b.virtual) continue;
		const delta = b.u >= a.u - RESET_TOLERANCE ? Math.max(0, b.u - a.u) : b.u;
		for (let day = a.day + 1; day <= b.day; day++) spend.set(dateOf(day), delta / span);
	}
	return spend;
}

export type WindowRate = { rate: number | null; coveredDays: number; days: number };

/**
 * Average spend per day over the `days` days ending today. `rate` is null until every day in the
 * window is covered; `coveredDays` counts the covered days back from today, for a progress hint.
 */
export function windowRate(spend: Map<string, number>, today: string, days: number): WindowRate {
	const end = dayNumber(today);
	let sum = 0;
	let coveredDays = 0;
	for (let day = end; day > end - days; day--) {
		const s = spend.get(dateOf(day));
		if (s === undefined) break;
		sum += s;
		coveredDays++;
	}
	return { rate: coveredDays === days ? sum / days : null, coveredDays, days };
}

export type Sparkline = {
	/** Oldest first; null for a day the history doesn't cover. */
	values: (number | null)[];
	coveredDays: number;
	/** True until SPARKLINE_MIN_DAYS days are covered. */
	collecting: boolean;
};

export function sparkline(spend: Map<string, number>, today: string, days = SPARKLINE_DAYS): Sparkline {
	const end = dayNumber(today);
	const values: (number | null)[] = [];
	for (let day = end - days + 1; day <= end; day++) values.push(spend.get(dateOf(day)) ?? null);
	const coveredDays = values.filter((v) => v !== null).length;
	return { values, coveredDays, collecting: coveredDays < SPARKLINE_MIN_DAYS };
}
