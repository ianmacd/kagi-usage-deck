import { describe, expect, it } from "vitest";

import { dailySpend, HISTORY_CAP_DAYS, MAX_GAP_DAYS, recordReading, sanitiseHistory, sparkline, windowRate } from "../src/history";
import { dateOf, dayNumber } from "../src/forecast";

/** Readings on consecutive days ending `end`, from cumulative values. */
const days = (end: string, values: number[]) => values.map((u, k) => ({ d: dateOf(dayNumber(end) - values.length + 1 + k), u }));
const cumulative = (n: number, perDay: number, from = 0) => Array.from({ length: n }, (_, k) => from + perDay * (k + 1));

describe("recordReading", () => {
	it("keeps the last reading of each day", () => {
		let h = recordReading([], "2026-12-18", 10);
		h = recordReading(h, "2026-12-18", 11.5);
		h = recordReading(h, "2026-12-19", 12);
		expect(h).toEqual([{ d: "2026-12-18", u: 11.5 }, { d: "2026-12-19", u: 12 }]);
	});

	it(`caps the history at ${HISTORY_CAP_DAYS} days`, () => {
		const h = recordReading(days("2026-12-17", cumulative(500, 1)), "2026-12-18", 999);
		expect(h).toHaveLength(HISTORY_CAP_DAYS);
		expect(h[0].d).toBe(dateOf(dayNumber("2026-12-18") - HISTORY_CAP_DAYS + 1));
		expect(h.at(-1)).toEqual({ d: "2026-12-18", u: 999 });
	});

	it("sanitises saved history", () => {
		expect(sanitiseHistory([{ d: "2026-12-19", u: 2 }, { d: "bad", u: 1 }, { d: "2026-12-18", u: -1 }, null, { d: "2026-12-17", u: 1 }])).toEqual([
			{ d: "2026-12-17", u: 1 },
			{ d: "2026-12-19", u: 2 },
		]);
		expect(sanitiseHistory("nonsense")).toEqual([]);
	});
});

describe("dailySpend", () => {
	it("is the difference between days; the first day isn't covered", () => {
		const s = dailySpend([{ d: "2026-12-16", u: 10 }, { d: "2026-12-17", u: 12.5 }, { d: "2026-12-18", u: 13 }]);
		expect([...s]).toEqual([["2026-12-17", 2.5], ["2026-12-18", 0.5]]);
	});

	it("spreads a short gap evenly", () => {
		const s = dailySpend([{ d: "2026-12-15", u: 10 }, { d: "2026-12-18", u: 16 }]);
		expect([...s]).toEqual([["2026-12-16", 2], ["2026-12-17", 2], ["2026-12-18", 2]]);
	});

	it(`leaves a gap of more than ${MAX_GAP_DAYS} days uncovered`, () => {
		expect(dailySpend([{ d: "2026-12-01", u: 10 }, { d: "2026-12-18", u: 30 }]).size).toBe(0);
	});

	it("treats a drop as a renewal reset when the period start is unknown", () => {
		const s = dailySpend([{ d: "2026-11-09", u: 530 }, { d: "2026-11-10", u: 1.2 }, { d: "2026-11-11", u: 2 }]);
		expect(s.get("2026-11-10")).toBe(1.2);
		expect(s.get("2026-11-11")).toBeCloseTo(0.8, 10);
	});

	it("uses the period start's $0, even when spend since renewal passes the old reading", () => {
		// Last old-period reading $3 on 8 Nov; renewal 10 Nov; $5 by 11 Nov. No drop, but a new period.
		const h = [{ d: "2026-11-08", u: 3 }, { d: "2026-11-11", u: 5 }];
		const s = dailySpend(h, "2026-11-10");
		expect(s.has("2026-11-09")).toBe(false); // old period's last day: unknown
		expect(s.get("2026-11-10")).toBe(2.5);
		expect(s.get("2026-11-11")).toBe(2.5);
	});

	it("knows the period's first day from $0 at the start", () => {
		const s = dailySpend([{ d: "2026-11-10", u: 1.5 }], "2026-11-10");
		expect([...s]).toEqual([["2026-11-10", 1.5]]);
	});
});

describe("windowRate", () => {
	const today = "2026-12-18";

	it("averages the last 7 and 30 days", () => {
		const s = dailySpend(days(today, cumulative(31, 2)));
		expect(windowRate(s, today, 7)).toEqual({ rate: 2, coveredDays: 7, days: 7 });
		expect(windowRate(s, today, 30).rate).toBeCloseTo(2, 10);
	});

	it("weights recent spend in the 7-day rate", () => {
		const values = [...cumulative(24, 1), ...cumulative(7, 3, 24)];
		const s = dailySpend(days(today, values));
		expect(windowRate(s, today, 7).rate).toBeCloseTo(3, 10);
		expect(windowRate(s, today, 30).rate).toBeCloseTo((23 + 21) / 30, 10);
	});

	it("needs every day of the window", () => {
		const s = dailySpend(days(today, cumulative(7, 2)));
		expect(windowRate(s, today, 7)).toEqual({ rate: null, coveredDays: 6, days: 7 });
		expect(windowRate(s, today, 30)).toMatchObject({ rate: null, coveredDays: 6 });
	});

	it("needs a reading today", () => {
		const s = dailySpend(days("2026-12-17", cumulative(10, 2)));
		expect(windowRate(s, today, 7)).toMatchObject({ rate: null, coveredDays: 0 });
	});

	it("carries across renewal", () => {
		// 5 days at $1 before renewal on 15 Dec, then $2 a day.
		const h = [...days("2026-12-14", cumulative(5, 1, 400)), ...days(today, cumulative(4, 2))];
		const s = dailySpend(h, "2026-12-15");
		expect(windowRate(s, today, 7).rate).toBeCloseTo((3 * 1 + 4 * 2) / 7, 10);
	});
});

describe("sparkline", () => {
	const today = "2026-12-18";

	it("collects until 7 days are covered", () => {
		expect(sparkline(dailySpend(days(today, cumulative(7, 1))), today)).toMatchObject({ coveredDays: 6, collecting: true });
		expect(sparkline(dailySpend(days(today, cumulative(8, 1))), today)).toMatchObject({ coveredDays: 7, collecting: false });
	});

	it("shows 30 days, oldest first, with gaps as null", () => {
		const sp = sparkline(dailySpend(days(today, cumulative(10, 1))), today);
		expect(sp.values).toHaveLength(30);
		expect(sp.values.slice(0, 21).every((v) => v === null)).toBe(true);
		expect(sp.values.slice(21)).toEqual(Array(9).fill(1));
	});
});
