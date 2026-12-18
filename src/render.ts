/**
 * Renders the key face as SVG. Pure: no Stream Deck APIs, so it can be previewed and tested.
 *
 * The canvas is 144 × 144, the high-DPI key size in the SDK guidelines (72 × 72 @2x). SVG scales,
 * so it stays sharp whatever the device's physical key resolution.
 */

import type { Background } from "./settings";
import {
	estimateWidthEm,
	fitFontSize,
	formatAmount,
	formatPercent,
	KEY_SIZE,
	pctLevel,
	svgDoc,
	text,
	textAt,
	type Theme,
	THEMES,
	type Thresholds,
	updatingDot,
} from "./svg";

export { estimateWidthEm, fitFontSize, FONT_FAMILY, formatAmount, formatPercent, KEY_SIZE, type Thresholds, toDataUri } from "./svg";

/** Header text at the top of the key. */
export const HEADER = "KAGI AI";

/** The yellow theme's colours, as named before themes existed. */
export const COLOURS = {
	background: THEMES.yellow.background,
	text: THEMES.yellow.text,
	ok: THEMES.yellow.ok,
	warn: THEMES.yellow.warn,
	crit: THEMES.yellow.crit,
	trackOpacity: THEMES.yellow.trackOpacity,
} as const;

/** Shared by every state: the background, and the elapsed fraction of the period for the pace tick. */
type Common = { updating?: boolean; background?: Background; paceFraction?: number | null };

export type KeyState = Common &
	(
		| { kind: "loading" }
		| { kind: "ok"; usedUsd: number; percent: number; thresholds: Thresholds; daysLeft?: number | null }
		| { kind: "error"; last?: { usedUsd: number; percent: number }; thresholds: Thresholds }
	);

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
export function barColour(percent: number, t: Thresholds, theme: Theme = THEMES.yellow): string {
	return theme[pctLevel(percent, t)];
}

function bar(theme: Theme, percent: number, colour: string, opacity = 1): string {
	const { margin, barY, barHeight } = LAYOUT;
	const width = KEY_SIZE - margin * 2;
	const r = barHeight / 2;
	const track = `<rect x="${margin}" y="${barY}" width="${width}" height="${barHeight}" rx="${r}" ry="${r}" fill="${theme.track}" fill-opacity="${theme.trackOpacity}"/>`;
	const clamped = Math.min(100, Math.max(0, percent));
	const fillW = Math.round((width * clamped) / 100 * 10) / 10;
	if (fillW <= 0) return track;
	const fr = Math.min(r, fillW / 2);
	const fill = `<rect x="${margin}" y="${barY}" width="${fillW}" height="${barHeight}" rx="${fr}" ry="${fr}" fill="${colour}" fill-opacity="${opacity}"/>`;
	return track + fill;
}

/**
 * "Where you should be by today": a tick across the bar at the elapsed fraction of the period,
 * with a halo in the background colour so it shows on the fill as well as the track.
 */
export function paceTick(theme: Theme, fraction: number): string {
	const { margin, barY, barHeight } = LAYOUT;
	const x = Math.round((margin + (KEY_SIZE - margin * 2) * Math.min(1, Math.max(0, fraction))) * 10) / 10;
	return `<rect class="pace" x="${x - 1}" y="${barY - 4}" width="2" height="${barHeight + 8}" fill="${theme.text}" stroke="${theme.background}" stroke-width="1"/>`;
}

/** Gap kept between the percentage and the days count, in px. */
const BOTTOM_GAP = 8;

/**
 * Percentage, plus days until renewal when known. With days, the percentage is aligned to the
 * left end of the bar and the days to the right end; without, the percentage is centred.
 */
function bottomRow(theme: Theme, pctText: string, over: boolean, daysLeft: number | null | undefined): string {
	const { margin, percentY, percentSize } = LAYOUT;
	const weight = over ? 700 : 600;
	const pctFill = `fill="${over ? theme.crit : theme.text}"`;
	if (daysLeft === null || daysLeft === undefined) {
		return text(KEY_SIZE / 2, percentY, percentSize, weight, pctText, pctFill);
	}
	const daysText = `${daysLeft}d`;
	const inner = KEY_SIZE - margin * 2;
	// Shrink both together if they wouldn't fit side by side (not expected for a yearly plan).
	const size = Math.min(percentSize, fitFontSize(`${pctText}${daysText}`, percentSize, inner - BOTTOM_GAP));
	const pct = textAt(margin, percentY, size, weight, "start", pctText, pctFill);
	const days = textAt(KEY_SIZE - margin, percentY, size, 600, "end", daysText, `fill="${theme.text}" fill-opacity="0.75"`);
	return pct + days;
}

export function renderKeySvg(state: KeyState): string {
	const theme = THEMES[state.background ?? "yellow"];
	const { margin } = LAYOUT;
	const c = KEY_SIZE / 2;
	const inner = KEY_SIZE - margin * 2;
	const fg = `fill="${theme.text}"`;
	const tick = state.paceFraction === null || state.paceFraction === undefined ? "" : paceTick(theme, state.paceFraction);
	const parts: string[] = [];

	parts.push(`<rect width="${KEY_SIZE}" height="${KEY_SIZE}" fill="${theme.background}"/>`);
	parts.push(text(c, LAYOUT.labelY, LAYOUT.labelSize, 700, HEADER, `letter-spacing="3" fill="${theme.header}"`));

	if (state.kind === "loading") {
		parts.push(text(c, LAYOUT.amountY, LAYOUT.amountMaxSize, 600, "…", fg));
		parts.push(bar(theme, 0, theme.ok));
	} else if (state.kind === "ok") {
		const amount = formatAmount(state.usedUsd);
		const colour = barColour(state.percent, state.thresholds, theme);
		const over = state.percent >= 100;
		parts.push(text(c, LAYOUT.amountY, fitFontSize(amount, LAYOUT.amountMaxSize, inner), 600, amount, fg));
		parts.push(bar(theme, state.percent, colour) + tick);
		parts.push(bottomRow(theme, formatPercent(state.percent), over, state.daysLeft));
	} else {
		parts.push(text(c, LAYOUT.amountY, LAYOUT.amountMaxSize, 700, "ERR", `${fg} letter-spacing="2"`));
		if (state.last) {
			const colour = barColour(state.last.percent, state.thresholds, theme);
			parts.push(bar(theme, state.last.percent, colour, 0.45) + tick);
			const label = `${formatAmount(state.last.usedUsd)} · ${formatPercent(state.last.percent)}`;
			parts.push(text(c, LAYOUT.percentY, fitFontSize(label, 16, inner), 600, label, `${fg} fill-opacity="0.75"`));
		} else {
			parts.push(bar(theme, 0, theme.ok));
			parts.push(text(c, LAYOUT.percentY, 15, 600, "no data", `${fg} fill-opacity="0.75"`));
		}
	}

	if (state.updating) parts.push(updatingDot(theme));

	return svgDoc(parts);
}
