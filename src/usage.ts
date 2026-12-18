/**
 * Parsing of `kagi usage` JSON output. Pure: no I/O, so it can be unit tested.
 */

export type Usage = {
	/** Plan name, e.g. "Family"; null when the CLI doesn't report one. */
	plan: string | null;
	usedUsd: number;
	limitUsd: number;
	/** used / limit × 100; 0 when the limit is 0. Not clamped, so it can exceed 100. */
	percent: number;
	/** Renewal date as "YYYY-MM-DD"; null when missing or not a valid date. */
	nextRenewal: string | null;
	/** kagi-cli's `usage_period`, e.g. "December 2025", when present. Logged only: its meaning isn't documented. */
	usagePeriod: string | null;
};

/** Returns the date if it is a real "YYYY-MM-DD" calendar date, else null. */
export function validDate(value: unknown): string | null {
	if (typeof value !== "string") return null;
	const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
	if (!m) return null;
	const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
	const date = new Date(y, mo - 1, d);
	if (date.getFullYear() !== y || date.getMonth() !== mo - 1 || date.getDate() !== d) return null;
	return m[0];
}

/**
 * Whole days from today until the renewal date, on the local calendar (so it ticks over at
 * local midnight). 0 on the renewal day; null if the date is invalid or has already passed.
 */
export function daysUntil(renewal: string | null | undefined, now: Date = new Date()): number | null {
	const date = validDate(renewal);
	if (!date) return null;
	const [y, mo, d] = date.split("-").map(Number);
	// Date.UTC on the local calendar dates avoids daylight-saving hour shifts.
	const target = Date.UTC(y, mo - 1, d);
	const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
	const days = Math.round((target - today) / 86_400_000);
	return days < 0 ? null : days;
}

export type ParseResult = { ok: true; usage: Usage } | { ok: false; error: string };

/** Percentage of the limit used. A limit of 0 (or less) counts as 0 %. */
export function usagePercent(usedUsd: number, limitUsd: number): number {
	if (!(limitUsd > 0)) return 0;
	return (usedUsd / limitUsd) * 100;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isAmount(value: unknown): value is number {
	return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

/** Parses the stdout of `kagi usage`. */
export function parseUsage(stdout: string): ParseResult {
	const text = stdout.trim();
	if (text === "") return { ok: false, error: "Empty output from kagi" };

	let data: unknown;
	try {
		data = JSON.parse(text);
	} catch (e) {
		return { ok: false, error: `Invalid JSON: ${(e as Error).message}` };
	}

	if (!isRecord(data)) return { ok: false, error: "Expected a JSON object" };

	const aiCost = data.ai_cost;
	if (!isRecord(aiCost)) return { ok: false, error: "Missing field: ai_cost" };

	const { used_usd: used, limit_usd: limit } = aiCost;
	if (used === undefined) return { ok: false, error: "Missing field: ai_cost.used_usd" };
	if (limit === undefined) return { ok: false, error: "Missing field: ai_cost.limit_usd" };
	if (!isAmount(used)) return { ok: false, error: "ai_cost.used_usd is not a non-negative number" };
	if (!isAmount(limit)) return { ok: false, error: "ai_cost.limit_usd is not a non-negative number" };

	const plan = typeof data.plan === "string" ? data.plan : null;
	// Optional: a missing or bad renewal date just hides the days count.
	const nextRenewal = validDate(data.next_renewal);

	const usagePeriod = typeof data.usage_period === "string" && data.usage_period.trim() !== "" ? data.usage_period.trim() : null;

	return { ok: true, usage: { plan, usedUsd: used, limitUsd: limit, percent: usagePercent(used, limit), nextRenewal, usagePeriod } };
}
