import { describe, expect, it } from "vitest";

import { billingPeriod, forecast, localToday, type Period, periodStart, runsOutLevel, TOO_EARLY_DAYS } from "../src/forecast";

const DEC_18 = new Date(2026, 11, 18, 15, 30);

function period(renewal = "2027-11-10", now = DEC_18, kind: "yearly" | "monthly" = "yearly"): Period {
	const p = billingPeriod(renewal, kind, now);
	if (!p.ok) throw new Error(p.reason);
	return p.period;
}

describe("periodStart", () => {
	it.each([
		["2027-11-10", "yearly", "2026-11-10"],
		["2028-02-29", "yearly", "2027-02-28"],
		["2027-11-10", "monthly", "2027-10-10"],
		["2027-01-15", "monthly", "2026-12-15"],
		["2027-03-31", "monthly", "2027-02-28"],
		["2028-03-31", "monthly", "2028-02-29"],
		["2027-05-31", "monthly", "2027-04-30"],
	] as const)("%s (%s) → %s", (renewal, kind, start) => expect(periodStart(renewal, kind)).toBe(start));

	it("rejects a bad date", () => expect(periodStart("2027-02-30", "yearly")).toBeNull());
});

describe("billingPeriod", () => {
	it("matches the worked example: 365 days, 38 elapsed, 327 left", () => {
		expect(period()).toMatchObject({ start: "2026-11-10", lengthDays: 365, elapsedDays: 38, leftDays: 327 });
		expect(period().elapsedFraction).toBeCloseTo(38 / 365, 10);
	});

	it("uses the local calendar, not UTC", () => {
		expect(localToday(new Date(2026, 11, 18, 23, 59))).toBe("2026-12-18");
		expect(localToday(new Date(2026, 11, 19, 0, 1))).toBe("2026-12-19");
	});

	it("is 0 elapsed on the first day and 0 left on renewal day", () => {
		expect(period("2027-11-10", new Date(2026, 10, 10, 9))).toMatchObject({ elapsedDays: 0, leftDays: 365 });
		expect(period("2027-11-10", new Date(2027, 10, 10, 9))).toMatchObject({ elapsedDays: 365, leftDays: 0 });
	});

	it("works out a monthly period", () => {
		expect(period("2027-01-10", DEC_18, "monthly")).toMatchObject({ start: "2026-12-10", lengthDays: 31, elapsedDays: 8, leftDays: 23 });
	});

	it("asks to check the period when today is outside it", () => {
		// Monthly on an annual plan: the period would start in October 2027.
		expect(billingPeriod("2027-11-10", "monthly", DEC_18)).toEqual({ ok: false, reason: "check-period" });
		// A stale reading after renewal.
		expect(billingPeriod("2026-12-01", "yearly", DEC_18)).toEqual({ ok: false, reason: "check-period" });
	});

	it("reports a missing renewal date", () => {
		expect(billingPeriod(null, "yearly", DEC_18)).toEqual({ ok: false, reason: "no-renewal" });
	});
});

describe("forecast (worked example: $40 of $540 on 18 Dec 2026)", () => {
	const f = forecast(period(), 40, 540);

	it("burn rate $1.05 a day", () => expect(f.avgRate).toBeCloseTo(40 / 38, 10));
	it("budget rate $1.48 a day", () => expect(f.budgetRate).toBeCloseTo(540 / 365, 10));
	it("pace 71 %", () => expect(f.pace! * 100).toBeCloseTo(71.15, 2));
	it("projects $384.21 (71.2 %) at renewal", () => {
		expect(f.projectedUsd).toBeCloseTo(384.21, 2);
		expect(f.projectedPct).toBeCloseTo(71.15, 2);
	});
	it("runs out on 6 Apr 2028, 148 days after renewal", () => expect(f.exhaustion).toEqual({ date: "2028-04-06", daysAfterRenewal: 148 }));
	it("can spend $1.53 a day until renewal", () => expect(f.canSpendPerDay).toBeCloseTo(500 / 327, 10));
	it("is not too early", () => expect(f.tooEarly).toBe(false));
});

describe("forecast edge cases", () => {
	it("is too early for the first 7 days only", () => {
		const at = (day: number) => forecast(period("2027-11-10", new Date(2026, 10, 10 + day, 12)), 5, 540);
		expect(TOO_EARLY_DAYS).toBe(7);
		expect(at(0).tooEarly).toBe(true);
		expect(at(6).tooEarly).toBe(true);
		expect(at(7).tooEarly).toBe(false);
	});

	it("has no rate on the first day and doesn't run out with no spend", () => {
		const first = forecast(period("2027-11-10", new Date(2026, 10, 10, 12)), 0, 540);
		expect(first.avgRate).toBeNull();
		expect(first.exhaustion).toBeNull();
		expect(forecast(period(), 0, 540).exhaustion).toBeNull();
	});

	it("runs out before renewal when spending fast", () => {
		const f = forecast(period(), 200, 540);
		// 540 / (200 / 38) = 102.6 days after 10 Nov 2026.
		expect(f.exhaustion).toEqual({ date: "2027-02-20", daysAfterRenewal: -263 });
		expect(f.projectedPct).toBeGreaterThan(100);
	});

	it("can spend nothing once over the limit, and everything left on renewal day", () => {
		expect(forecast(period(), 600, 540).canSpendPerDay).toBe(0);
		expect(forecast(period("2027-11-10", new Date(2027, 10, 10, 8)), 500, 540).canSpendPerDay).toBe(40);
	});
});

describe("runsOutLevel", () => {
	it.each([
		[null, "ok"],
		[148, "ok"],
		[0, "ok"],
		[-1, "warn"],
		[-30, "warn"],
		[-31, "crit"],
		[-263, "crit"],
	] as const)("%s days after renewal → %s", (days, level) => {
		expect(runsOutLevel(days === null ? null : { date: "x", daysAfterRenewal: days }, 30)).toBe(level);
	});

	it("follows the warning setting", () => expect(runsOutLevel({ date: "x", daysAfterRenewal: -31 }, 60)).toBe("warn"));
});
