/**
 * Shared pieces for drawing keys: themes, text, fitting and formatting. Pure.
 *
 * The canvas is 144 × 144, the high-DPI key size in the SDK guidelines (72 × 72 @2x). SVG scales,
 * so it stays sharp whatever the device's physical key resolution.
 */

import type { Level } from "./forecast";
import type { Background } from "./settings";

export const KEY_SIZE = 144;
/** Side margin. */
export const MARGIN = 14;
export const INNER = KEY_SIZE - MARGIN * 2;

/** Segoe UI ships with Windows; Semibold is selected through the weight. */
export const FONT_FAMILY = "'Segoe UI', 'Segoe UI Variable', Arial, sans-serif";

export type Theme = {
	background: string;
	/** Main text. */
	text: string;
	/** Header text. */
	header: string;
	ok: string;
	warn: string;
	crit: string;
	/** Bar track: `track` at `trackOpacity`. */
	track: string;
	trackOpacity: number;
};

export const THEMES: Record<Background, Theme> = {
	yellow: {
		/** Kagi yellow and graphite. */
		background: "#FFB319",
		text: "#191919",
		header: "#191919",
		/** Kagi's grass, orange and red, darkened to reach ≥ 3:1 contrast on the yellow. */
		ok: "#2A6B2E",
		warn: "#B4471A",
		crit: "#9E1C1C",
		track: "#191919",
		trackOpacity: 0.16,
	},
	graphite: {
		/** Kagi graphite, with Kagi's own grass, orange and red, which reach ≥ 3:1 on it as they are. */
		background: "#191919",
		text: "#F2F2F2",
		header: "#FFB319",
		ok: "#60AA55",
		warn: "#FD6820",
		crit: "#D0312D",
		track: "#FFFFFF",
		trackOpacity: 0.18,
	},
};

export type Thresholds = { warnPct: number; critPct: number };

/** Level for a percentage of the limit. At or above 100 % it is always crit. */
export function pctLevel(percent: number, t: Thresholds): Level {
	if (percent >= 100 || percent >= t.critPct) return "crit";
	if (percent >= t.warnPct) return "warn";
	return "ok";
}

export function formatAmount(usd: number): string {
	return `$${usd.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** Whole dollars, for projections where cents would be false precision. */
export function formatWholeAmount(usd: number): string {
	return `$${Math.round(usd).toLocaleString("en-GB")}`;
}

export function formatPercent(percent: number): string {
	return percent >= 1000 ? `${Math.round(percent)}%` : `${percent.toFixed(1)}%`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "6 Apr" and "2028" from "2028-04-06". */
export function formatDayMonth(date: string): { dayMonth: string; year: string } {
	const [y, m, d] = date.split("-").map(Number);
	return { dayMonth: `${d} ${MONTHS[m - 1]}`, year: String(y) };
}

/**
 * Approximate advance widths for Segoe UI Semibold, in ems. Digits are tabular in Segoe UI.
 * Slightly generous so the estimate errs on the side of shrinking.
 */
function charWidthEm(ch: string): number {
	if ((ch >= "0" && ch <= "9") || ch === "$") return 0.56;
	if (ch === "," || ch === "." || ch === "·" || ch === ":") return 0.27;
	if (ch === " ") return 0.28;
	if (ch === "%") return 0.85;
	if (ch === "/" || ch === "-") return 0.42;
	if ("iljtfr".includes(ch)) return 0.36;
	if ("mw".includes(ch)) return 0.88;
	if (ch >= "a" && ch <= "z") return 0.57;
	if ("MW".includes(ch)) return 0.95;
	return 0.68;
}

export function estimateWidthEm(text: string): number {
	let w = 0;
	for (const ch of text) w += charWidthEm(ch);
	return w;
}

/** Largest font size (≤ max) at which the text fits in the given width. */
export function fitFontSize(text: string, maxSize: number, width: number): number {
	const size = width / estimateWidthEm(text);
	return Math.floor(Math.min(maxSize, size) * 10) / 10;
}

export function esc(s: string): string {
	return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export function textAt(x: number, y: number, size: number, weight: number, anchor: "start" | "middle" | "end", content: string, extra = ""): string {
	return `<text x="${x}" y="${y}" font-family="${FONT_FAMILY}" font-size="${size}" font-weight="${weight}" text-anchor="${anchor}" ${extra}>${esc(content)}</text>`;
}

export function text(x: number, y: number, size: number, weight: number, content: string, extra = ""): string {
	return textAt(x, y, size, weight, "middle", content, extra);
}

/** Centred text, shrunk to fit the key's inner width. */
export function fitText(y: number, maxSize: number, weight: number, content: string, extra = ""): string {
	return text(KEY_SIZE / 2, y, fitFontSize(content, maxSize, INNER), weight, content, extra);
}

/** Small dot in the top-right corner while a refresh is running. */
export function updatingDot(theme: Theme): string {
	return `<circle cx="${KEY_SIZE - 14}" cy="14" r="5" fill="${theme.text}" fill-opacity="0.55"/>`;
}

export function svgDoc(parts: string[]): string {
	return `<svg xmlns="http://www.w3.org/2000/svg" width="${KEY_SIZE}" height="${KEY_SIZE}" viewBox="0 0 ${KEY_SIZE} ${KEY_SIZE}">${parts.join("")}</svg>`;
}

/** SVG as a data URI, URL-encoded as the SDK expects for `setImage`. */
export function toDataUri(svg: string): string {
	return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}
