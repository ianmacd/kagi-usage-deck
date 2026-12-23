import { Resvg } from "@resvg/resvg-js";
import { describe, expect, it } from "vitest";

import { dateOf, dayNumber } from "../src/forecast";
import type { DayReading } from "../src/history";
import { type ActionKind, type KeyData, renderAction } from "../src/keys";
import { HEADER_SPACING } from "../src/render-forecast";
import { BURN_MODES, type KagiSettings, type LastGood, resolveSettings } from "../src/settings";
import { FONT_FAMILY, KEY_SIZE, MARGIN, THEMES } from "../src/svg";
import { MEASURING_FONTS } from "./fonts";

const NOW = new Date(2026, 11, 18, 12);
const KINDS: ActionKind[] = ["usage", "burn-rate", "runs-out", "by-renewal", "forecast", "sparkline"];

const lastGood = (usedUsd: number, limitUsd = 540, nextRenewal = "2027-11-10"): LastGood => ({
	plan: "Family",
	usedUsd,
	limitUsd,
	percent: (usedUsd / limitUsd) * 100,
	nextRenewal,
	at: NOW.toISOString(),
});

/** `n` days of steady spend at `perDay`, ending today, starting from $0 at the period start. */
function history(n: number, perDay: number): DayReading[] {
	const end = dayNumber("2026-12-18");
	return Array.from({ length: n }, (_, k) => ({ d: dateOf(end - n + 1 + k), u: perDay * (38 - n + 1 + k) }));
}

const data = (usedUsd: number, extra: Partial<KeyData> = {}): KeyData => ({
	lastGood: lastGood(usedUsd),
	history: history(35, usedUsd / 38),
	failed: false,
	updating: false,
	billing: "yearly",
	...extra,
});

const render = (kind: ActionKind, d: KeyData, settings: KagiSettings = {}, now = NOW) => renderAction(kind, resolveSettings(settings), d, now);

function luminance(hex: string): number {
	const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const contrast = (a: string, b: string) => {
	const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
	return (x + 0.05) / (y + 0.05);
};

describe("graphite theme contrast", () => {
	const t = THEMES.graphite;
	it.each([t.ok, t.warn, t.crit, t.header])("%s has ≥ 3:1 contrast on graphite", (c) => expect(contrast(c, t.background)).toBeGreaterThanOrEqual(3));
	it("text has ≥ 7:1 contrast on graphite", () => expect(contrast(t.text, t.background)).toBeGreaterThanOrEqual(7));
	it("uses Kagi's own brand colours", () => expect([t.ok, t.warn, t.crit]).toEqual(["#60AA55", "#FD6820", "#D0312D"]));
});

describe("pace tick on the usage key", () => {
	it("sits at the elapsed fraction of the period (38 of 365 days)", () => {
		const x = MARGIN + (KEY_SIZE - 2 * MARGIN) * (38 / 365);
		const svg = render("usage", data(40));
		const m = /class="pace" x="([\d.]+)"/.exec(svg);
		expect(Number(m![1]) + 1).toBeCloseTo(x, 0);
	});

	it("is at the left end on the first day and the right end on renewal day", () => {
		expect(render("usage", data(0), {}, new Date(2026, 10, 10, 9))).toContain(`class="pace" x="${MARGIN - 1}"`);
		expect(render("usage", data(500), {}, new Date(2027, 10, 10, 9))).toContain(`class="pace" x="${KEY_SIZE - MARGIN - 1}"`);
	});

	it("is left out when the period is unknown", () => {
		expect(render("usage", { ...data(40), lastGood: { ...lastGood(40), nextRenewal: null } })).not.toContain('class="pace"');
	});

	it("is kept on the error state's dimmed bar", () => expect(render("usage", data(40, { failed: true }))).toContain('class="pace"'));
});

describe("burn-rate key", () => {
	it("cycles avg → 7d → 30d", () => expect(BURN_MODES).toEqual(["avg", "7d", "30d"]));

	it("shows the mode in the header", () => {
		expect(render("burn-rate", data(40))).toContain(">AVG BURN<");
		expect(render("burn-rate", data(40), { burnMode: "7d" })).toContain(">7-DAY BURN<");
		expect(render("burn-rate", data(40), { burnMode: "30d" })).toContain(">30-DAY BURN<");
	});

	it("shows the average and what can be spent", () => {
		const svg = render("burn-rate", data(40));
		expect(svg).toContain(">$1.05<");
		expect(svg).toContain(">can spend $1.53/day<");
	});

	it("shows the 30-day rate as collecting until there are 30 days", () => {
		const short = render("burn-rate", { ...data(40), history: history(12, 40 / 38) }, { burnMode: "30d" });
		expect(short).toContain(">collecting<");
		expect(short).toContain(">11 of 30 days<");
		expect(short).toContain("can spend");
		expect(render("burn-rate", data(40), { burnMode: "30d" })).toContain(">$1.05<");
	});

	it("shows too early for the average in the first week", () => {
		const svg = render("burn-rate", data(2), {}, new Date(2026, 10, 13, 12));
		expect(svg).toContain(">too early<");
		expect(svg).toContain(">forecast in 4d<");
	});
});

describe("forecast keys", () => {
	it.each(["runs-out", "by-renewal", "forecast"] as const)("%s shows too early in the first 7 days", (kind) => {
		expect(render(kind, data(2), {}, new Date(2026, 10, 16, 12))).toContain(">too early<");
		expect(render(kind, data(2), {}, new Date(2026, 10, 17, 12))).not.toContain(">too early<");
	});

	it("runs out: date, year, spare days and colour", () => {
		const svg = render("runs-out", data(40));
		expect(svg).toMatch(new RegExp(`fill="${THEMES.yellow.ok}"[^>]*>6 Apr<`));
		expect(svg).toContain(">2028<");
		expect(svg).toContain(">148d spare<");
	});

	it("runs out: amber within the setting's days, red earlier", () => {
		expect(render("runs-out", data(59.5))).toMatch(new RegExp(`fill="${THEMES.yellow.warn}"[^>]*>21d short<`));
		expect(render("runs-out", data(59.5), { warnDays: 10 })).toMatch(new RegExp(`fill="${THEMES.yellow.crit}"[^>]*>21d short<`));
	});

	it("by renewal: projected amount and percentage, projection hatched", () => {
		const svg = render("by-renewal", data(40));
		expect(svg).toContain(">$384<");
		expect(svg).toContain(">71%<");
		expect(svg).toContain('fill="url(#hatch)"');
	});

	it("forecast chart: label, and a red dot where the projection passes the limit", () => {
		expect(render("forecast", data(40))).toContain(">71% · $384<");
		const bad = render("forecast", data(200));
		expect(bad).toContain(">out 20 Feb<");
		expect(bad).toContain(`r="4.5" fill="${THEMES.yellow.crit}"`);
	});

	it("asks to check the billing period when it doesn't fit the renewal date", () => {
		expect(render("by-renewal", data(40, { billing: "monthly" }))).toContain(">billing period<");
	});

	it("says when there is no renewal date", () => {
		expect(render("runs-out", { ...data(40), lastGood: { ...lastGood(40), nextRenewal: null } })).toContain(">no renewal<");
	});
});

describe("sparkline key", () => {
	it("collects until 7 days are covered", () => {
		const svg = render("sparkline", { ...data(40), history: history(4, 1) });
		expect(svg).toContain(">collecting<");
		expect(svg).toContain(">3 of 7 days<");
	});

	it("draws 30 bars and the average", () => {
		const svg = render("sparkline", data(40));
		expect(svg).toContain(">avg $1.05/day<");
		expect((svg.match(/<rect x="[\d.]+" y="[\d.]+" width="[\d.]+" height="[\d.]+" fill="#/g) ?? []).length).toBe(30);
	});
});

describe("states shared by every key", () => {
	it.each(KINDS)("%s: loading, error and updating", (kind) => {
		expect(render(kind, { ...data(0), lastGood: undefined })).toContain(">…<");
		expect(render(kind, data(40, { failed: true }))).toContain(">ERR<");
		expect(render(kind, data(40, { updating: true }))).toContain("<circle cx=\"130\" cy=\"14\" r=\"5\"");
	});

	it.each(KINDS)("%s: graphite background", (kind) => {
		expect(render(kind, data(40), { background: "graphite" })).toContain(`fill="${THEMES.graphite.background}"`);
	});
});

// ── Text fit, measured with the real fonts ──────────────────────────────────

type Box = { content: string; left: number; right: number };
const measured = new Map<string, Box>();

/** Every <text> in the SVG, rendered alone: its left and right edges. Colour doesn't affect the size. */
function textBoxes(svg: string): Box[] {
	return [...svg.matchAll(/<text [^>]*>[^<]*<\/text>/g)].map(([el]) => {
		const key = el.replace(/ fill(-opacity)?="[^"]*"/g, "");
		let box = measured.get(key);
		if (!box) {
			const doc = `<svg xmlns="http://www.w3.org/2000/svg" width="${KEY_SIZE}" height="${KEY_SIZE}">${key}</svg>`;
			const b = new Resvg(doc, { font: MEASURING_FONTS }).getBBox();
			box = { content: />([^<]*)</.exec(el)![1], left: b?.x ?? 0, right: (b?.x ?? 0) + (b?.width ?? 0) };
			measured.set(key, box);
		}
		return box;
	});
}

describe("text fit (measured with system fonts)", () => {
	const cases: [string, string][] = [];
	for (const kind of KINDS) {
		for (const bg of ["yellow", "graphite"] as const) {
			for (const [used, limit] of [
				[0, 540],
				[40, 540],
				[59.5, 540],
				[200, 540],
				[1234.56, 540],
				[12345.67, 20000],
				[99999.99, 100000],
			]) {
				for (const burnMode of kind === "burn-rate" ? BURN_MODES : (["avg"] as const)) {
					const d = { ...data(used), lastGood: lastGood(used, limit), history: history(35, used / 38) };
					cases.push([`${kind} ${bg} ${burnMode} $${used}`, render(kind, d, { background: bg, burnMode })]);
				}
			}
		}
		cases.push([`${kind} collecting`, render(kind, { ...data(40), history: history(12, 1) }, { burnMode: "30d" })]);
		cases.push([`${kind} too early`, render(kind, data(2), {}, new Date(2026, 10, 10, 12))]);
		cases.push([`${kind} check period`, render(kind, data(40, { billing: "monthly" }))]);
		cases.push([`${kind} no renewal`, render(kind, { ...data(40), lastGood: { ...lastGood(40), nextRenewal: null } })]);
		cases.push([`${kind} error`, render(kind, data(40, { failed: true }))]);
	}
	// A far-off exhaustion date and a long runway.
	cases.push(["runs-out far", render("runs-out", { ...data(0.4), lastGood: lastGood(0.4, 100000) })]);

	it.each(cases)("%s: every text stays inside the key's margins", (_name, svg) => {
		for (const box of textBoxes(svg)) {
			expect(box.left, box.content).toBeGreaterThanOrEqual(MARGIN - 2);
			expect(box.right, box.content).toBeLessThanOrEqual(KEY_SIZE - MARGIN + 2);
		}
	});

	it.each(["AVG BURN", "7-DAY BURN", "30-DAY BURN", "RUNS OUT", "BY RENEWAL", "FORECAST", "DAILY SPEND", "ERR"])("header %s stays clear of the updating dot", (header) => {
		const el = `<text x="72" y="24" font-family="${FONT_FAMILY}" font-size="12" font-weight="700" text-anchor="middle" letter-spacing="${HEADER_SPACING}">${header}</text>`;
		const [box] = textBoxes(`<svg>${el}</svg>`);
		expect(box.left).toBeGreaterThanOrEqual(MARGIN);
		// The dot is a radius-5 circle centred 14 px in from the top-right corner.
		expect(box.right).toBeLessThan(KEY_SIZE - 14 - 5 - 2);
	});
});
