/**
 * Writes preview PNGs of the key to previews/: 7 %, 65 %, 95 %, plus a few edge cases,
 * and a contact sheet with all of them side by side.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { type KeyState, KEY_SIZE, renderKeySvg } from "../src/render";
import { DEFAULT_CRIT_PCT, DEFAULT_WARN_PCT } from "../src/settings";
import { svgToPng } from "./svg-to-png";

const limit = 540;
const t = { warnPct: DEFAULT_WARN_PCT, critPct: DEFAULT_CRIT_PCT };
const at = (pct: number, daysLeft: number | null = 330): KeyState => ({ kind: "ok", usedUsd: Math.round(limit * pct) / 100, percent: pct, thresholds: t, daysLeft });

const cases: [string, KeyState][] = [
	["07pct", { kind: "ok", usedUsd: 38.97, percent: 7.2167, thresholds: t, daysLeft: 330 }],
	["80pct", at(80, 42)],
	["95pct", at(95, 7)],
	["over100", { kind: "ok", usedUsd: 602.1, percent: 111.5, thresholds: t, daysLeft: 365 }],
	["wide-amount", { kind: "ok", usedUsd: 1234.56, percent: 45, thresholds: t, daysLeft: 0 }],
	["no-renewal", { kind: "ok", usedUsd: 38.97, percent: 7.2167, thresholds: t, daysLeft: null }],
	["updating", { kind: "ok", usedUsd: 38.97, percent: 7.2167, thresholds: t, daysLeft: 330, updating: true }],
	["error", { kind: "error", last: { usedUsd: 38.97, percent: 7.2 }, thresholds: t }],
	["loading", { kind: "loading" }],
];

const outDir = path.resolve("previews");
mkdirSync(outDir, { recursive: true });

const scale = 2;
for (const [name, state] of cases) {
	const svg = renderKeySvg(state);
	writeFileSync(path.join(outDir, `key-${name}.svg`), svg);
	writeFileSync(path.join(outDir, `key-${name}.png`), svgToPng(svg, KEY_SIZE * scale));
}

// Contact sheet: the three requested states on top, extras below.
const gap = 16;
const cols = 4;
const rows = Math.ceil(cases.length / cols);
const cell = KEY_SIZE + gap;
const sheetW = cols * cell + gap;
const sheetH = rows * (cell + 18) + gap;
const inner = cases
	.map(([name, state], i) => {
		const x = gap + (i % cols) * cell;
		const y = gap + Math.floor(i / cols) * (cell + 18);
		const body = renderKeySvg(state).replace(/^<svg[^>]*>/, "").replace(/<\/svg>$/, "");
		return `<g transform="translate(${x} ${y})"><clipPath id="c${i}"><rect width="${KEY_SIZE}" height="${KEY_SIZE}" rx="18"/></clipPath><g clip-path="url(#c${i})">${body}</g>
<text x="${KEY_SIZE / 2}" y="${KEY_SIZE + 14}" font-family="Segoe UI" font-size="11" fill="#ccc" text-anchor="middle">${name}</text></g>`;
	})
	.join("");
const sheet = `<svg xmlns="http://www.w3.org/2000/svg" width="${sheetW}" height="${sheetH}" viewBox="0 0 ${sheetW} ${sheetH}"><rect width="100%" height="100%" fill="#111"/>${inner}</svg>`;
writeFileSync(path.join(outDir, "contact-sheet.png"), svgToPng(sheet, sheetW * scale));

console.log(`Wrote ${cases.length} previews and contact-sheet.png to ${outDir}`);
