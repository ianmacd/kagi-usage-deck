/** Generates the plugin's static PNG icons from SVG. */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { type ActionKind, renderAction } from "../src/keys";
import { renderKeySvg } from "../src/render";
import { DEFAULT_CRIT_PCT, DEFAULT_WARN_PCT, resolveSettings } from "../src/settings";
import { svgToPng } from "./svg-to-png";

const root = path.resolve("com.ian.kagi-usage.sdPlugin/imgs");

function write(rel: string, svg: string, size: number) {
	const file = path.join(root, rel);
	mkdirSync(path.dirname(file), { recursive: true });
	writeFileSync(`${file}.png`, svgToPng(svg, size));
	writeFileSync(`${file}@2x.png`, svgToPng(svg, size * 2));
}

// Monochrome gauge glyph (white on transparent) for the action list and category, per Elgato's guidelines.
const glyph = (stroke: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" viewBox="0 0 40 40">
<rect x="4" y="16" width="32" height="9" rx="4.5" fill="none" stroke="${stroke}" stroke-width="2.5"/>
<rect x="6.5" y="18.5" width="12" height="4" rx="2" fill="${stroke}"/>
</svg>`;

write("actions/usage/icon", glyph("#FFFFFF"), 20);

// One glyph per forecast action, in the same style.
const svg40 = (body: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" viewBox="0 0 40 40" fill="none" stroke="#FFFFFF" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
const glyphs: Record<Exclude<ActionKind, "usage">, string> = {
	// Speedometer: an arc and a needle.
	"burn-rate": svg40(`<path d="M7 28 A14 14 0 1 1 33 28"/><path d="M20 26 L27 15"/><circle cx="20" cy="26" r="2" fill="#FFFFFF"/>`),
	// Timeline with a diamond marker and an end stop.
	"runs-out": svg40(`<path d="M5 20 H31"/><path d="M33 13 V27"/><path d="M22 14 L28 20 L22 26 L16 20 Z" fill="#FFFFFF"/>`),
	// Bar with solid and hatched parts.
	"by-renewal": svg40(`<rect x="4" y="15" width="32" height="10" rx="5"/><path d="M9 15 V25 M9 15 H16 V25" fill="#FFFFFF"/><path d="M20 24 L24 16 M25 24 L29 16"/>`),
	// Rising line, solid then dashed, under a dashed limit.
	"forecast": svg40(`<path d="M5 33 H35" stroke-opacity="0.6"/><path d="M5 9 H35" stroke-dasharray="3 3"/><path d="M5 31 L18 23"/><path d="M18 23 L35 13" stroke-dasharray="4 3"/>`),
	// Daily bars.
	"sparkline": svg40(`<path d="M8 32 V22 M14 32 V16 M20 32 V25 M26 32 V12 M32 32 V19"/>`),
};
for (const [kind, svg] of Object.entries(glyphs)) {
	write(`actions/${kind}/icon`, svg, 20);
	// Default key image before the first refresh.
	write(`actions/${kind}/key`, renderAction(kind as ActionKind, resolveSettings({}), { lastGood: undefined, history: [], failed: false, updating: false, billing: "yearly" }), 72);
}
write("plugin/category-icon", glyph("#FFFFFF"), 28);

// Default key image (before the first refresh) and the plugin icon.
write("actions/usage/key", renderKeySvg({ kind: "loading" }), 72);
write("plugin/marketplace", renderKeySvg({ kind: "ok", usedUsd: 38.97, percent: 7.2, thresholds: { warnPct: DEFAULT_WARN_PCT, critPct: DEFAULT_CRIT_PCT } }), 256);

console.log(`Icons written to ${root}`);
