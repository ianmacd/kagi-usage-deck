import { describe, expect, it } from "vitest";

import { daysUntil, parseUsage, usagePercent, validDate } from "../src/usage";

const sample = (used: unknown, limit: unknown, extra: Record<string, unknown> = {}) =>
	JSON.stringify({ plan: "Family", ai_cost: { used_usd: used, limit_usd: limit }, next_renewal: "2027-11-10", daily_usage: [], ...extra });

describe("parseUsage", () => {
	it("parses normal output", () => {
		const r = parseUsage(sample(38.97, 540.0));
		expect(r.ok).toBe(true);
		if (!r.ok) return;
		expect(r.usage.plan).toBe("Family");
		expect(r.usage.usedUsd).toBe(38.97);
		expect(r.usage.limitUsd).toBe(540);
		expect(r.usage.percent).toBeCloseTo(7.2167, 3);
	});

	it("parses pretty-printed output with surrounding whitespace", () => {
		const text = `\n${JSON.stringify(JSON.parse(sample(38.97, 540)), null, 2)}\r\n`;
		expect(parseUsage(text).ok).toBe(true);
	});

	it("handles 0 %", () => {
		const r = parseUsage(sample(0, 540));
		expect(r.ok && r.usage.percent).toBe(0);
	});

	it("keeps values over 100 %", () => {
		const r = parseUsage(sample(600, 540));
		expect(r.ok).toBe(true);
		if (r.ok) expect(r.usage.percent).toBeCloseTo(111.11, 2);
	});

	it("treats a limit of 0 as 0 %", () => {
		const r = parseUsage(sample(12.5, 0));
		expect(r.ok).toBe(true);
		if (r.ok) {
			expect(r.usage.percent).toBe(0);
			expect(r.usage.usedUsd).toBe(12.5);
		}
	});

	it("tolerates a missing plan", () => {
		const r = parseUsage(JSON.stringify({ ai_cost: { used_usd: 1, limit_usd: 2 } }));
		expect(r.ok && r.usage.plan).toBe(null);
	});

	it.each([
		["ai_cost", JSON.stringify({ plan: "Family" }), /ai_cost/],
		["used_usd", JSON.stringify({ ai_cost: { limit_usd: 540 } }), /used_usd/],
		["limit_usd", JSON.stringify({ ai_cost: { used_usd: 1 } }), /limit_usd/],
	])("rejects missing %s", (_name, text, pattern) => {
		const r = parseUsage(text);
		expect(r.ok).toBe(false);
		if (!r.ok) expect(r.error).toMatch(pattern);
	});

	it.each([
		["string", sample("38.97", 540)],
		["null", sample(null, 540)],
		["negative", sample(-1, 540)],
		["non-object ai_cost", JSON.stringify({ ai_cost: 5 })],
		["array root", "[1,2,3]"],
		["number root", "42"],
	])("rejects wrong types (%s)", (_name, text) => {
		expect(parseUsage(text).ok).toBe(false);
	});

	it("rejects invalid JSON", () => {
		const r = parseUsage("{ plan: Family");
		expect(r.ok).toBe(false);
		if (!r.ok) expect(r.error).toMatch(/Invalid JSON/);
	});

	it.each(["", "   \r\n  "])("rejects empty output %j", (text) => {
		const r = parseUsage(text);
		expect(r.ok).toBe(false);
		if (!r.ok) expect(r.error).toMatch(/Empty/);
	});
});

describe("usagePercent", () => {
	it("computes used / limit × 100", () => expect(usagePercent(270, 540)).toBe(50));
	it("returns 0 for a zero limit", () => expect(usagePercent(5, 0)).toBe(0));
});

describe("next_renewal", () => {
	it("is parsed from normal output", () => {
		const r = parseUsage(sample(38.97, 540));
		expect(r.ok && r.usage.nextRenewal).toBe("2027-11-10");
	});

	it.each([
		["missing", JSON.stringify({ ai_cost: { used_usd: 1, limit_usd: 2 } })],
		["not a date", sample(1, 2, { next_renewal: "soon" })],
		["impossible date", sample(1, 2, { next_renewal: "2027-02-30" })],
		["wrong type", sample(1, 2, { next_renewal: 20271110 })],
	])("is null but not an error when %s", (_name, text) => {
		const r = parseUsage(text);
		expect(r.ok).toBe(true);
		if (r.ok) expect(r.usage.nextRenewal).toBe(null);
	});

	it("validDate accepts leap days only in leap years", () => {
		expect(validDate("2028-02-29")).toBe("2028-02-29");
		expect(validDate("2027-02-29")).toBe(null);
	});
});

describe("daysUntil", () => {
	const at = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h);

	it("counts whole days on the local calendar", () => {
		expect(daysUntil("2027-11-10", at(2026, 12, 15))).toBe(330);
	});
	it("doesn't depend on the time of day", () => {
		expect(daysUntil("2026-12-16", at(2026, 12, 15, 0))).toBe(1);
		expect(daysUntil("2026-12-16", at(2026, 12, 15, 23))).toBe(1);
	});
	it("is 0 on the renewal day", () => expect(daysUntil("2026-12-15", at(2026, 12, 15))).toBe(0));
	it("is null once the date has passed", () => expect(daysUntil("2026-12-14", at(2026, 12, 15))).toBe(null));
	it("is null for a missing or invalid date", () => {
		expect(daysUntil(null)).toBe(null);
		expect(daysUntil(undefined)).toBe(null);
		expect(daysUntil("nonsense")).toBe(null);
	});
	it("spans the clocks going forward and back", () => {
		expect(daysUntil("2027-04-01", at(2027, 3, 1))).toBe(31);
		expect(daysUntil("2027-11-01", at(2027, 10, 1))).toBe(31);
	});
});
