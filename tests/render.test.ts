import { Resvg } from "@resvg/resvg-js";
import { describe, expect, it } from "vitest";

import { barColour, COLOURS, FONT_FAMILY, fitFontSize, formatAmount, formatPercent, HEADER, KEY_SIZE, renderKeySvg } from "../src/render";
import { resolveSettings } from "../src/settings";
import { MEASURING_FONTS } from "./fonts";

const t = { warnPct: 50, critPct: 80 };

/** Measures rendered text width with real system fonts (Segoe UI on Windows). */
function measure(text: string, size: number, weight = 600): number {
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="100"><text x="10" y="60" font-family="${FONT_FAMILY}" font-size="${size}" font-weight="${weight}">${text}</text></svg>`;
	const box = new Resvg(svg, { font: MEASURING_FONTS }).getBBox();
	return box?.width ?? 0;
}

function luminance(hex: string): number {
	const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const contrast = (a: string, b: string) => {
	const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
	return (x + 0.05) / (y + 0.05);
};

describe("barColour", () => {
	it.each([
		[0, COLOURS.ok],
		[49.9, COLOURS.ok],
		[50, COLOURS.warn],
		[79.9, COLOURS.warn],
		[80, COLOURS.crit],
		[150, COLOURS.crit],
	])("%d %% → %s", (pct, colour) => expect(barColour(pct, t)).toBe(colour));

	it("is red at 100 % even with a higher critical threshold", () => {
		expect(barColour(100, { warnPct: 50, critPct: 120 })).toBe(COLOURS.crit);
	});
});

describe("formatting", () => {
	it("formats amounts with thousands separators", () => expect(formatAmount(1234.56)).toBe("$1,234.56"));
	it("formats percentages to one decimal", () => expect(formatPercent(7.2167)).toBe("7.2%"));
});

describe("text fit (measured with system fonts)", () => {
	const width = KEY_SIZE - 28;
	it.each(["$38.97", "$540.00", "$1,234.56", "$12,345.67"])("%s fits the key", (amount) => {
		const size = fitFontSize(amount, 34, width);
		expect(measure(amount, size)).toBeLessThanOrEqual(width);
	});

	it("keeps short amounts at full size", () => expect(fitFontSize("$38.97", 34, width)).toBe(34));
});

describe("colours", () => {
	it.each([COLOURS.ok, COLOURS.warn, COLOURS.crit, COLOURS.text])("%s has ≥ 3:1 contrast on the yellow", (c) => {
		expect(contrast(c, COLOURS.background)).toBeGreaterThanOrEqual(3);
	});
});

describe("renderKeySvg", () => {
	const ok = (percent: number) => renderKeySvg({ kind: "ok", usedUsd: 1, percent, thresholds: t });

	it("turns the percentage red at 100 % or more", () => {
		expect(ok(100)).toContain(`fill="${COLOURS.crit}">100.0%`);
		expect(ok(99)).not.toContain(`fill="${COLOURS.crit}">99.0%`);
	});

	it("draws a full bar when over 100 %", () => {
		expect(ok(150)).toContain(`width="${KEY_SIZE - 28}" height="16" rx="8" ry="8" fill="${COLOURS.crit}"`);
	});

	it("shows ERR and the last good value on error", () => {
		const svg = renderKeySvg({ kind: "error", last: { usedUsd: 38.97, percent: 7.2 }, thresholds: t });
		expect(svg).toContain(">ERR<");
		expect(svg).toContain("$38.97");
	});

	it("adds the updating dot only while updating", () => {
		expect(renderKeySvg({ kind: "loading", updating: true })).toContain("<circle");
		expect(renderKeySvg({ kind: "loading" })).not.toContain("<circle");
	});
});

describe("resolveSettings", () => {
	it("applies defaults", () => {
		expect(resolveSettings({})).toMatchObject({ exePath: "kagi.exe", intervalMinutes: 10, warnPct: 75, critPct: 90 });
	});
	it("parses strings from the Property Inspector and enforces the 1-minute minimum", () => {
		expect(resolveSettings({ intervalMinutes: "0.2", warnPct: "60", critPct: "90" })).toMatchObject({ intervalMinutes: 1, warnPct: 60, critPct: 90 });
	});
	it("falls back on nonsense", () => {
		expect(resolveSettings({ intervalMinutes: "abc", exePath: "  " })).toMatchObject({ intervalMinutes: 10, exePath: "kagi.exe" });
	});
});

describe("bottom row with days until renewal", () => {
	const width = KEY_SIZE - 28;
	const row = (percent: number, daysLeft: number | null) => renderKeySvg({ kind: "ok", usedUsd: 1, percent, daysLeft, thresholds: t });

	it.each([
		[7.2167, 330],
		[100, 365],
		[111.5, 366],
		[999.9, 366],
	])("%s %% and %sd fit side by side with a gap", (pct, days) => {
		const svg = row(pct, days);
		const size = Number(/font-size="([\d.]+)"[^>]*text-anchor="end"/.exec(svg)![1]);
		const gap = width - measure(formatPercent(pct), size, pct >= 100 ? 700 : 600) - measure(`${days}d`, size);
		expect(gap).toBeGreaterThanOrEqual(6);
	});

	it("aligns the percentage left and the days right", () => {
		const svg = row(7.2, 330);
		expect(svg).toMatch(/x="14"[^>]*text-anchor="start"[^>]*>7\.2%</);
		expect(svg).toMatch(/x="130"[^>]*text-anchor="end"[^>]*>330d</);
	});

	it("centres the percentage when the days are unknown", () => {
		const svg = row(7.2, null);
		expect(svg).toMatch(/x="72"[^>]*text-anchor="middle"[^>]*>7\.2%</);
		expect(svg).not.toMatch(/\d+d</);
	});

	it("shows 0d on the renewal day", () => expect(row(7.2, 0)).toMatch(/>0d</));
});

describe("header", () => {
	it("reads KAGI AI", () => expect(renderKeySvg({ kind: "loading" })).toContain(`>${HEADER}<`));

	it("fits and stays clear of the updating dot", () => {
		const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${KEY_SIZE}" height="${KEY_SIZE}"><text x="72" y="30" font-family="${FONT_FAMILY}" font-size="15" font-weight="700" text-anchor="middle" letter-spacing="3">${HEADER}</text></svg>`;
		const b = new Resvg(svg, { font: MEASURING_FONTS }).getBBox()!;
		expect(b.x).toBeGreaterThanOrEqual(14);
		// The dot is a radius-5 circle centred 14 px in from the top-right corner.
		expect(b.x + b.width).toBeLessThan(KEY_SIZE - 14 - 5 - 4);
	});
});
