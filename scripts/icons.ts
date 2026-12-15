/** Generates the plugin's static PNG icons from SVG. */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { renderKeySvg } from "../src/render";
import { DEFAULT_CRIT_PCT, DEFAULT_WARN_PCT } from "../src/settings";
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
write("plugin/category-icon", glyph("#FFFFFF"), 28);

// Default key image (before the first refresh) and the plugin icon.
write("actions/usage/key", renderKeySvg({ kind: "loading" }), 72);
write("plugin/marketplace", renderKeySvg({ kind: "ok", usedUsd: 38.97, percent: 7.2, thresholds: { warnPct: DEFAULT_WARN_PCT, critPct: DEFAULT_CRIT_PCT } }), 256);

console.log(`Icons written to ${root}`);
