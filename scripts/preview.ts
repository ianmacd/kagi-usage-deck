/**
 * Writes preview PNGs of every action to previews/: good, close and bad cases on both
 * backgrounds, plus the notices (too early, collecting, error, loading), and a contact sheet.
 * With --docs it also writes docs/key-states.png for the README.
 *
 * The date is fixed at 18 Dec 2026 on a yearly plan renewing 10 Nov 2027, $540 limit.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { dateOf, dayNumber } from "../src/forecast";
import type { DayReading } from "../src/history";
import { type ActionKind, type KeyData, renderAction } from "../src/keys";
import { type Background, type KagiSettings, type LastGood, resolveSettings } from "../src/settings";
import { KEY_SIZE } from "../src/svg";
import { svgToPng } from "./svg-to-png";

const NOW = new Date(2026, 11, 18, 12, 0);
const TODAY = "2026-12-18";
const START = "2026-11-10";
const RENEWAL = "2027-11-10";
const LIMIT = 540;

const lastGood = (usedUsd: number, renewal = RENEWAL): LastGood => ({
	plan: "Family",
	usedUsd,
	limitUsd: LIMIT,
	percent: (usedUsd / LIMIT) * 100,
	nextRenewal: renewal,
	at: NOW.toISOString(),
});

/**
 * Daily readings for the last `days` days ending today, consistent with `used` since the period
 * start, with uneven daily spend and the previous period's readings before the renewal drop.
 */
function history(used: number, days = 45): DayReading[] {
	const end = dayNumber(TODAY);
	const start = dayNumber(START);
	const wobble = (k: number) => 0.35 + 1.3 * (Math.abs(Math.sin(k * 12.9898) * 43758.5453) % 1);
	const inPeriod = Array.from({ length: end - start + 1 }, (_, k) => wobble(k));
	const scale = used / inPeriod.reduce((a, b) => a + b, 0);
	const out: DayReading[] = [];
	let old = 380;
	let cum = 0;
	for (let day = end - days + 1; day <= end; day++) {
		if (day < start) out.push({ d: dateOf(day), u: Math.round((old += 1.2 * wobble(day)) * 100) / 100 });
		else out.push({ d: dateOf(day), u: Math.round((cum += inPeriod[day - start] * scale) * 100) / 100 });
	}
	return out;
}

const data = (usedUsd: number, extra: Partial<KeyData> = {}): KeyData => ({
	lastGood: lastGood(usedUsd),
	history: history(usedUsd),
	failed: false,
	updating: false,
	billing: "yearly",
	...extra,
});

type Case = { name: string; kind: ActionKind; settings?: KagiSettings; data: KeyData; now?: Date };

/** Spend that gives each key a good, close and bad look. */
const SCENARIOS: Record<ActionKind, [number, number, number]> = {
	usage: [40, 432, 513],
	"burn-rate": [40, 50, 120],
	"runs-out": [40, 59.5, 140],
	"by-renewal": [40, 50, 200],
	forecast: [40, 50, 200],
	sparkline: [40, 60, 150],
};
const BURN_MODES_SHOWN = ["avg", "7d", "30d"] as const;

function mainCases(bg: Background): Case[] {
	const cases: Case[] = [];
	for (const [kind, used] of Object.entries(SCENARIOS) as [ActionKind, number[]][]) {
		["good", "close", "bad"].forEach((label, k) => {
			const settings: KagiSettings = { background: bg, ...(kind === "burn-rate" ? { burnMode: BURN_MODES_SHOWN[k] } : {}) };
			cases.push({ name: `${kind}-${label}-${bg}`, kind, settings, data: data(used[k]) });
		});
	}
	return cases;
}

const extras: Case[] = [
	{ name: "too-early", kind: "runs-out", data: { ...data(3), lastGood: lastGood(3) }, now: new Date(2026, 10, 13, 12) },
	{ name: "burn-too-early-graphite", kind: "burn-rate", settings: { background: "graphite" }, data: data(3), now: new Date(2026, 10, 13, 12) },
	{ name: "burn-30d-collecting", kind: "burn-rate", settings: { burnMode: "30d" }, data: { ...data(40), history: history(40, 12) } },
	{ name: "sparkline-collecting", kind: "sparkline", data: { ...data(40), history: history(40, 4) } },
	{ name: "sparkline-collecting-graphite", kind: "sparkline", settings: { background: "graphite" }, data: { ...data(40), history: history(40, 4) } },
	{ name: "error-forecast", kind: "forecast", data: data(40, { failed: true }) },
	{ name: "error-usage-graphite", kind: "usage", settings: { background: "graphite" }, data: data(40, { failed: true }) },
	{ name: "loading-updating", kind: "by-renewal", data: { ...data(0), lastGood: undefined, updating: true } },
	{ name: "check-period", kind: "by-renewal", data: data(40, { billing: "monthly" }) },
	{ name: "no-spend", kind: "runs-out", data: data(0) },
	{ name: "usage-updating-graphite", kind: "usage", settings: { background: "graphite" }, data: data(40, { updating: true }) },
];

const render = (c: Case) => renderAction(c.kind, resolveSettings(c.settings), c.data, c.now ?? NOW);

/** Grid of keys with captions, `cols` wide. */
function sheet(cases: Case[], cols: number, caption = true): { svg: string; width: number } {
	const gap = 16;
	const cell = KEY_SIZE + gap;
	const capH = caption ? 18 : 0;
	const rows = Math.ceil(cases.length / cols);
	const width = cols * cell + gap;
	const height = rows * (cell + capH) + gap;
	const inner = cases
		.map((c, i) => {
			const x = gap + (i % cols) * cell;
			const y = gap + Math.floor(i / cols) * (cell + capH);
			const body = render(c).replace(/^<svg[^>]*>/, "").replace(/<\/svg>$/, "").replace(/id="hatch"/g, `id="hatch${i}"`).replace(/url\(#hatch\)/g, `url(#hatch${i})`);
			const cap = caption ? `<text x="${KEY_SIZE / 2}" y="${KEY_SIZE + 14}" font-family="Segoe UI" font-size="10" fill="#ccc" text-anchor="middle">${c.name}</text>` : "";
			return `<g transform="translate(${x} ${y})"><clipPath id="c${i}"><rect width="${KEY_SIZE}" height="${KEY_SIZE}" rx="18"/></clipPath><g clip-path="url(#c${i})">${body}</g>${cap}</g>`;
		})
		.join("");
	return { svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="100%" height="100%" fill="#111"/>${inner}</svg>`, width };
}

const outDir = path.resolve("previews");
mkdirSync(outDir, { recursive: true });
const scale = 2;

const yellow = mainCases("yellow");
const graphite = mainCases("graphite");
const all = [...yellow, ...graphite, ...extras];
for (const c of all) writeFileSync(path.join(outDir, `key-${c.name}.png`), svgToPng(render(c), KEY_SIZE * scale));

// Contact sheets: each action's good/close/bad, yellow then graphite, one action per row.
const rows: Case[] = [];
for (let k = 0; k < yellow.length; k += 3) rows.push(...yellow.slice(k, k + 3), ...graphite.slice(k, k + 3));
const main = sheet(rows, 6);
writeFileSync(path.join(outDir, "contact-sheet.png"), svgToPng(main.svg, main.width * scale));
const ex = sheet(extras, 4);
writeFileSync(path.join(outDir, "contact-sheet-notices.png"), svgToPng(ex.svg, ex.width * scale));

if (process.argv.includes("--docs")) {
	// README image: one of each action on yellow, then on graphite.
	const pick = (set: Case[]) => (["usage", "burn-rate", "runs-out", "by-renewal", "forecast", "sparkline"] as ActionKind[]).map((kind) => set.find((c) => c.kind === kind && c.name.includes(kind === "runs-out" || kind === "by-renewal" ? "close" : "good"))!);
	const docs = sheet([...pick(yellow), ...pick(graphite)], 6, false);
	writeFileSync(path.resolve("docs/key-states.png"), svgToPng(docs.svg, docs.width * scale));
	console.log("Wrote docs/key-states.png");
}

console.log(`Wrote ${all.length} previews and contact sheets to ${outDir}`);
