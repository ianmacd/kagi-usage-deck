/**
 * Renders the key face as SVG. Pure: no Stream Deck APIs, so it can be previewed and tested.
 *
 * The canvas is 144 × 144, the high-DPI key size in the SDK guidelines (72 × 72 @2x). SVG scales,
 * so it stays sharp whatever the device's physical key resolution.
 */

export const KEY_SIZE = 144;

/** Header text at the top of the key. */
export const HEADER = "KAGI AI";

export const COLOURS = {
	/** Kagi yellow. */
	background: "#FFB319",
	/** Kagi graphite. */
	text: "#191919",
	/** Bar colours: Kagi's grass, orange and red, darkened to reach ≥ 3:1 contrast on the yellow. */
	ok: "#2A6B2E",
	warn: "#B4471A",
	crit: "#9E1C1C",
	/** Track: graphite at low opacity. */
	trackOpacity: 0.16,
} as const;

/** Segoe UI ships with Windows; Semibold is selected through the weight. */
export const FONT_FAMILY = "'Segoe UI', 'Segoe UI Variable', Arial, sans-serif";

export type Thresholds = { warnPct: number; critPct: number };

export type KeyState =
	| { kind: "loading"; updating?: boolean }
	| { kind: "ok"; usedUsd: number; percent: number; thresholds: Thresholds; daysLeft?: number | null; updating?: boolean }
	| { kind: "error"; last?: { usedUsd: number; percent: number }; thresholds: Thresholds; updating?: boolean };

const LAYOUT = {
	margin: 14,
	labelY: 30,
	labelSize: 15,
	amountY: 72,
	amountMaxSize: 34,
	barY: 86,
	barHeight: 16, // ≈ 11 % of the key height
	percentY: 126,
	percentSize: 19,
} as const;

/** Bar colour for a percentage. At or above 100 % it is always red. */
export function barColour(percent: number, t: Thresholds): string {
	if (percent >= 100 || percent >= t.critPct) return COLOURS.crit;
	if (percent >= t.warnPct) return COLOURS.warn;
	return COLOURS.ok;
}

export function formatAmount(usd: number): string {
	return `$${usd.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function formatPercent(percent: number): string {
	return percent >= 1000 ? `${Math.round(percent)}%` : `${percent.toFixed(1)}%`;
}

/**
 * Approximate advance widths for Segoe UI Semibold, in ems. Digits are tabular in Segoe UI.
 * Slightly generous so the estimate errs on the side of shrinking.
 */
function estimateWidthEm(text: string): number {
	let w = 0;
	for (const ch of text) {
		if (ch >= "0" && ch <= "9") w += 0.56;
		else if (ch === "$") w += 0.56;
		else if (ch === "," || ch === ".") w += 0.25;
		else if (ch === "%") w += 0.85;
		else w += 0.65;
	}
	return w;
}

/** Largest font size (≤ max) at which the text fits in the given width. */
export function fitFontSize(text: string, maxSize: number, width: number): number {
	const size = width / estimateWidthEm(text);
	return Math.floor(Math.min(maxSize, size) * 10) / 10;
}

function esc(s: string): string {
	return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function textAt(x: number, y: number, size: number, weight: number, anchor: "start" | "middle" | "end", content: string, extra = ""): string {
	return `<text x="${x}" y="${y}" font-family="${FONT_FAMILY}" font-size="${size}" font-weight="${weight}" text-anchor="${anchor}" ${extra}>${esc(content)}</text>`;
}

function text(x: number, y: number, size: number, weight: number, content: string, extra = ""): string {
	return textAt(x, y, size, weight, "middle", content, extra);
}

function bar(percent: number, colour: string, opacity = 1): string {
	const { margin, barY, barHeight } = LAYOUT;
	const width = KEY_SIZE - margin * 2;
	const r = barHeight / 2;
	const track = `<rect x="${margin}" y="${barY}" width="${width}" height="${barHeight}" rx="${r}" ry="${r}" fill="${COLOURS.text}" fill-opacity="${COLOURS.trackOpacity}"/>`;
	const clamped = Math.min(100, Math.max(0, percent));
	const fillW = Math.round((width * clamped) / 100 * 10) / 10;
	if (fillW <= 0) return track;
	const fr = Math.min(r, fillW / 2);
	const fill = `<rect x="${margin}" y="${barY}" width="${fillW}" height="${barHeight}" rx="${fr}" ry="${fr}" fill="${colour}" fill-opacity="${opacity}"/>`;
	return track + fill;
}

/** Gap kept between the percentage and the days count, in px. */
const BOTTOM_GAP = 8;

/**
 * Percentage, plus days until renewal when known. With days, the percentage is aligned to the
 * left end of the bar and the days to the right end; without, the percentage is centred.
 */
function bottomRow(pctText: string, over: boolean, daysLeft: number | null | undefined): string {
	const { margin, percentY, percentSize } = LAYOUT;
	const weight = over ? 700 : 600;
	const pctFill = `fill="${over ? COLOURS.crit : COLOURS.text}"`;
	if (daysLeft === null || daysLeft === undefined) {
		return text(KEY_SIZE / 2, percentY, percentSize, weight, pctText, pctFill);
	}
	const daysText = `${daysLeft}d`;
	const inner = KEY_SIZE - margin * 2;
	// Shrink both together if they wouldn't fit side by side (not expected for a yearly plan).
	const size = Math.min(percentSize, fitFontSize(`${pctText}${daysText}`, percentSize, inner - BOTTOM_GAP));
	const pct = textAt(margin, percentY, size, weight, "start", pctText, pctFill);
	const days = textAt(KEY_SIZE - margin, percentY, size, 600, "end", daysText, `fill="${COLOURS.text}" fill-opacity="0.75"`);
	return pct + days;
}

/** Small dot in the top-right corner while a refresh is running. */
function updatingDot(): string {
	return `<circle cx="${KEY_SIZE - 14}" cy="14" r="5" fill="${COLOURS.text}" fill-opacity="0.55"/>`;
}

export function renderKeySvg(state: KeyState): string {
	const { margin } = LAYOUT;
	const c = KEY_SIZE / 2;
	const inner = KEY_SIZE - margin * 2;
	const parts: string[] = [];

	parts.push(`<rect width="${KEY_SIZE}" height="${KEY_SIZE}" fill="${COLOURS.background}"/>`);
	parts.push(text(c, LAYOUT.labelY, LAYOUT.labelSize, 700, HEADER, `letter-spacing="3" fill="${COLOURS.text}"`));

	if (state.kind === "loading") {
		parts.push(text(c, LAYOUT.amountY, LAYOUT.amountMaxSize, 600, "…", `fill="${COLOURS.text}"`));
		parts.push(bar(0, COLOURS.ok));
	} else if (state.kind === "ok") {
		const amount = formatAmount(state.usedUsd);
		const colour = barColour(state.percent, state.thresholds);
		const over = state.percent >= 100;
		parts.push(text(c, LAYOUT.amountY, fitFontSize(amount, LAYOUT.amountMaxSize, inner), 600, amount, `fill="${COLOURS.text}"`));
		parts.push(bar(state.percent, colour));
		parts.push(bottomRow(formatPercent(state.percent), over, state.daysLeft));
	} else {
		parts.push(text(c, LAYOUT.amountY, LAYOUT.amountMaxSize, 700, "ERR", `fill="${COLOURS.text}" letter-spacing="2"`));
		if (state.last) {
			const colour = barColour(state.last.percent, state.thresholds);
			parts.push(bar(state.last.percent, colour, 0.45));
			const label = `${formatAmount(state.last.usedUsd)} · ${formatPercent(state.last.percent)}`;
			parts.push(text(c, LAYOUT.percentY, fitFontSize(label, 16, inner), 600, label, `fill="${COLOURS.text}" fill-opacity="0.75"`));
		} else {
			parts.push(bar(0, COLOURS.ok));
			parts.push(text(c, LAYOUT.percentY, 15, 600, "no data", `fill="${COLOURS.text}" fill-opacity="0.75"`));
		}
	}

	if (state.updating) parts.push(updatingDot());

	return `<svg xmlns="http://www.w3.org/2000/svg" width="${KEY_SIZE}" height="${KEY_SIZE}" viewBox="0 0 ${KEY_SIZE} ${KEY_SIZE}">${parts.join("")}</svg>`;
}

/** SVG as a data URI, URL-encoded as the SDK expects for `setImage`. */
export function toDataUri(svg: string): string {
	return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}
