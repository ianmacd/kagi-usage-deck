/**
 * Draws the forecast keys: burn rate, runs out, by renewal, forecast chart and sparkline. Pure.
 */

import type { Exhaustion, Forecast, Level } from "./forecast";
import type { BurnMode } from "./settings";
import {
	fitFontSize,
	fitText,
	formatAmount,
	formatDayMonth,
	formatWholeAmount,
	INNER,
	KEY_SIZE,
	MARGIN,
	pctLevel,
	svgDoc,
	text,
	type Theme,
	type Thresholds,
	updatingDot,
} from "./svg";

export type Status = { updating?: boolean; failed?: boolean };

/** Shown instead of figures when there's nothing sensible to show yet. */
export type Notice =
	| { kind: "loading" }
	| { kind: "no-data" }
	| { kind: "no-renewal" }
	| { kind: "check-period" }
	| { kind: "too-early"; elapsedDays: number; needDays: number }
	| { kind: "collecting"; haveDays: number; needDays: number };

const C = KEY_SIZE / 2;
const HEADER_Y = 24;
const BOTTOM_Y = 128;
const MUTED = 0.7;
export const HEADER_SPACING = 2;

const fill = (colour: string, opacity = 1) => `fill="${colour}"${opacity === 1 ? "" : ` fill-opacity="${opacity}"`}`;

/** Background, header (ERR in red after a failed refresh) and the updating dot around a body. */
function frame(theme: Theme, header: string, status: Status, body: string[]): string {
	const head = status.failed
		? text(C, HEADER_Y, 12, 700, "ERR", `letter-spacing="${HEADER_SPACING}" ${fill(theme.crit)}`)
		: text(C, HEADER_Y, 12, 700, header, `letter-spacing="${HEADER_SPACING}" ${fill(theme.header)}`);
	const parts = [`<rect width="${KEY_SIZE}" height="${KEY_SIZE}" fill="${theme.background}"/>`, head, ...body];
	if (status.updating) parts.push(updatingDot(theme));
	return svgDoc(parts);
}

function track(theme: Theme, y: number, h: number, x = MARGIN, w = INNER): string {
	return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${h / 2}" fill="${theme.track}" fill-opacity="${theme.trackOpacity}"/>`;
}

function barFill(y: number, h: number, width: number, colour: string, x = MARGIN): string {
	const w = Math.round(Math.max(0, Math.min(INNER, width)) * 10) / 10;
	if (w <= 0) return "";
	return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${Math.min(h / 2, w / 2)}" fill="${colour}"/>`;
}

/** Body for a notice. `bottom` is left free for the key's own bottom line. */
function noticeBody(theme: Theme, n: Notice): string[] {
	const fg = fill(theme.text);
	const muted = fill(theme.text, MUTED);
	const progress = (f: number) => [track(theme, 80, 6, 30, INNER - 32), barFill(80, 6, (INNER - 32) * Math.min(1, f), theme.text, 30)];
	switch (n.kind) {
		case "loading":
			return [text(C, 76, 34, 600, "…", fg)];
		case "no-data":
			return [text(C, 76, 20, 600, "no data", fg)];
		case "no-renewal":
			return [text(C, 66, 18, 600, "no renewal", fg), text(C, 88, 18, 600, "date", fg)];
		case "check-period":
			return [text(C, 66, 18, 600, "check the", fg), fitText(88, 18, 600, "billing period", fg)];
		case "too-early": {
			const left = Math.max(1, n.needDays - n.elapsedDays);
			return [text(C, 66, 22, 600, "too early", fg), ...progress(n.elapsedDays / n.needDays), text(C, 106, 13, 600, `forecast in ${left}d`, muted)];
		}
		case "collecting":
			return [text(C, 66, 21, 600, "collecting", fg), ...progress(n.haveDays / n.needDays), text(C, 106, 13, 600, `${n.haveDays} of ${n.needDays} days`, muted)];
	}
}

// ── Burn rate ───────────────────────────────────────────────────────────────

export const BURN_HEADERS: Record<BurnMode, string> = { avg: "AVG BURN", "7d": "7-DAY BURN", "30d": "30-DAY BURN" };

export type BurnInput = {
	theme: Theme;
	status: Status;
	mode: BurnMode;
	thresholds: Thresholds;
	/** Either a rate or a notice. */
	rate: number | null;
	notice?: Notice;
	/** Budget rate, for the pace bar; null hides the bar. */
	budgetRate: number | null;
	/** Can spend per day until renewal; null hides the bottom line. */
	canSpend: number | null;
};

export function canSpendText(perDay: number): string {
	return `can spend ${formatAmount(perDay)}/day`;
}

export function renderBurnRateSvg(i: BurnInput): string {
	const { theme } = i;
	const body: string[] = [];
	if (i.notice || i.rate === null) {
		body.push(...noticeBody(theme, i.notice ?? { kind: "loading" }));
	} else {
		const amount = formatAmount(i.rate);
		// Amount plus a smaller "/day", fitted together.
		const size = Math.min(32, fitFontSize(`${amount}/da`, 32, INNER));
		body.push(text(C, 64, size, 600, amount, fill(theme.text)));
		body.push(text(C, 82, 12, 600, "per day", fill(theme.text, MUTED)));
		if (i.budgetRate && i.budgetRate > 0) {
			// Pace bar from 0 to twice the budget rate; the tick marks the budget rate.
			const pace = i.rate / i.budgetRate;
			const colour = theme[pctLevel(pace * 100, i.thresholds)];
			body.push(track(theme, 92, 12), barFill(92, 12, (INNER * pace) / 2, colour));
			body.push(`<rect x="${C - 1}" y="88" width="2" height="20" fill="${theme.text}" stroke="${theme.background}" stroke-width="1"/>`);
		}
	}
	if (i.canSpend !== null) body.push(fitText(BOTTOM_Y, 14, 600, canSpendText(i.canSpend), fill(theme.text)));
	return frame(theme, BURN_HEADERS[i.mode], i.status, body);
}

// ── Runs out ────────────────────────────────────────────────────────────────

export type RunsOutInput = { theme: Theme; status: Status; notice?: Notice; forecast?: Forecast; level?: Level };

/** "148d spare", "20d short" or, with no spending, null. */
export function runwayText(ex: Exhaustion | null): string | null {
	if (!ex) return null;
	return ex.daysAfterRenewal >= 0 ? `${ex.daysAfterRenewal}d spare` : `${-ex.daysAfterRenewal}d short`;
}

export function renderRunsOutSvg(i: RunsOutInput): string {
	const { theme } = i;
	const f = i.forecast;
	if (i.notice || !f) return frame(theme, "RUNS OUT", i.status, noticeBody(theme, i.notice ?? { kind: "loading" }));

	const colour = theme[i.level ?? "ok"];
	const ex = f.exhaustion;
	const body: string[] = [];
	if (ex) {
		const { dayMonth, year } = formatDayMonth(ex.date);
		body.push(fitText(60, 30, 700, dayMonth, fill(colour)), text(C, 78, 13, 600, year, fill(theme.text, MUTED)));
	} else {
		body.push(text(C, 60, 30, 700, "never", fill(colour)), text(C, 78, 13, 600, "no spend yet", fill(theme.text, MUTED)));
	}

	// Timeline from period start (x0) to renewal (x1); beyond renewal an arrow at the right edge.
	const x0 = MARGIN;
	const x1 = 112;
	const ty = 98;
	const tdx = x0 + (x1 - x0) * f.elapsedFraction;
	const frac = ex ? (ex.daysAfterRenewal + f.lengthDays) / f.lengthDays : Infinity;
	const beyond = frac > 1;
	const exx = beyond ? 128 : x0 + (x1 - x0) * Math.max(0, frac);
	const marker = beyond
		? `<path d="M${exx - 8},${ty - 6} L${exx},${ty} L${exx - 8},${ty + 6} Z" fill="${colour}"/>`
		: `<path d="M${exx},${ty - 7} L${exx + 6},${ty} L${exx},${ty + 7} L${exx - 6},${ty} Z" fill="${colour}"/>`;
	body.push(
		`<rect x="${x0}" y="${ty - 2}" width="${x1 - x0}" height="4" rx="2" fill="${theme.track}" fill-opacity="${theme.trackOpacity * 1.6}"/>`,
		`<rect x="${tdx}" y="${ty - 2}" width="${Math.max(0, exx - tdx)}" height="4" fill="${colour}"/>`,
		`<rect x="${x1 - 1}" y="${ty - 9}" width="2" height="18" fill="${theme.text}"/>`,
		`<circle cx="${tdx}" cy="${ty}" r="4" fill="${theme.text}"/>`,
		marker,
	);
	const note = runwayText(ex);
	if (note) body.push(fitText(BOTTOM_Y, 15, 700, note, fill(colour)));
	return frame(theme, "RUNS OUT", i.status, body);
}

// ── By renewal ──────────────────────────────────────────────────────────────

export type ByRenewalInput = { theme: Theme; status: Status; thresholds: Thresholds; notice?: Notice; forecast?: Forecast };

export function renderByRenewalSvg(i: ByRenewalInput): string {
	const { theme } = i;
	const f = i.forecast;
	if (i.notice || !f) return frame(theme, "BY RENEWAL", i.status, noticeBody(theme, i.notice ?? { kind: "loading" }));

	const colour = theme[pctLevel(f.projectedPct, i.thresholds)];
	const usedPct = f.limitUsd > 0 ? (f.usedUsd / f.limitUsd) * 100 : 0;
	const over = f.projectedPct >= 100;
	const y = 84;
	const h = 14;
	const projW = (INNER * Math.min(100, f.projectedPct)) / 100;
	// Projection hatched in the bar colour; actual spend solid on top.
	const hatch =
		`<defs><pattern id="hatch" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">` +
		`<rect width="2.5" height="5" fill="${colour}"/></pattern></defs>`;
	const projected = projW > 0 ? `<rect x="${MARGIN}" y="${y}" width="${Math.round(projW * 10) / 10}" height="${h}" rx="${Math.min(h / 2, projW / 2)}" fill="url(#hatch)"/>` : "";
	const amount = formatWholeAmount(f.projectedUsd);
	return frame(theme, "BY RENEWAL", i.status, [
		hatch,
		fitText(68, 34, 600, amount, fill(theme.text)),
		track(theme, y, h),
		projected,
		barFill(y, h, (INNER * Math.min(100, usedPct)) / 100, colour),
		text(C, 126, 19, over ? 700 : 600, `${Math.round(f.projectedPct)}%`, fill(over ? theme.crit : theme.text)),
	]);
}

// ── Forecast chart ──────────────────────────────────────────────────────────

export type ChartInput = { theme: Theme; status: Status; thresholds: Thresholds; notice?: Notice; forecast?: Forecast };

/** "71% · $384" while within the limit; "out 20 Feb" when the projection passes it. */
export function chartLabel(f: Forecast): string {
	if (f.projectedPct >= 100 && f.exhaustion) return `out ${formatDayMonth(f.exhaustion.date).dayMonth}`;
	return `${Math.round(f.projectedPct)}% · ${formatWholeAmount(f.projectedUsd)}`;
}

export function renderChartSvg(i: ChartInput): string {
	const { theme } = i;
	const f = i.forecast;
	if (i.notice || !f) return frame(theme, "FORECAST", i.status, noticeBody(theme, i.notice ?? { kind: "loading" }));

	const level = pctLevel(f.projectedPct, i.thresholds);
	const c = theme[level];
	const x0 = 16;
	const x1 = 128;
	const yb = 108;
	const yt = 38;
	const max = Math.max(f.limitUsd, f.projectedUsd, f.usedUsd, 0.01) * 1.05;
	const Y = (v: number) => Math.round((yb - (v / max) * (yb - yt)) * 10) / 10;
	const tdx = Math.round((x0 + (x1 - x0) * f.elapsedFraction) * 10) / 10;
	const yUsed = Y(f.usedUsd);
	// Where the projection line crosses the limit, if it does by renewal.
	const cross = f.projectedUsd > f.limitUsd && f.limitUsd > 0 && f.avgRate ? Math.min(x1, x0 + (x1 - x0) * (f.limitUsd / f.avgRate / f.lengthDays)) : null;
	const crossDot = cross !== null ? `<circle cx="${Math.round(cross * 10) / 10}" cy="${Y(f.limitUsd)}" r="4.5" fill="${theme.crit}"/>` : "";
	const body = [
		`<line x1="${x0}" y1="${yb}" x2="${x1}" y2="${yb}" stroke="${theme.text}" stroke-opacity="0.35" stroke-width="1.5"/>`,
		`<line x1="${x0}" y1="${Y(f.limitUsd)}" x2="${x1}" y2="${Y(f.limitUsd)}" stroke="${theme.text}" stroke-width="1.5" stroke-dasharray="3 3"/>`,
		`<path d="M${x0},${yb} L${tdx},${yUsed} L${tdx},${yb} Z" fill="${c}" fill-opacity="0.3"/>`,
		`<line x1="${x0}" y1="${yb}" x2="${tdx}" y2="${yUsed}" stroke="${c}" stroke-width="3" stroke-linecap="round"/>`,
		`<line x1="${tdx}" y1="${yUsed}" x2="${x1}" y2="${Y(f.projectedUsd)}" stroke="${c}" stroke-width="2.5" stroke-dasharray="5 4"/>`,
		crossDot,
		`<circle cx="${tdx}" cy="${yUsed}" r="3.5" fill="${theme.text}"/>`,
		fitText(130, 15, 700, chartLabel(f), fill(level === "ok" ? theme.text : c)),
	];
	return frame(theme, "FORECAST", i.status, body);
}

// ── Sparkline ───────────────────────────────────────────────────────────────

export type SparklineInput = {
	theme: Theme;
	status: Status;
	notice?: Notice;
	/** Daily spend, oldest first; null for days without data. */
	values?: (number | null)[];
	/** Budget rate, drawn as a dashed line; null hides it. */
	budgetRate: number | null;
};

export function sparkLevel(spend: number, budgetRate: number | null): Level {
	if (!budgetRate) return "ok";
	if (spend > budgetRate * 2) return "crit";
	return spend > budgetRate ? "warn" : "ok";
}

export function renderSparklineSvg(i: SparklineInput): string {
	const { theme } = i;
	const values = i.values ?? [];
	if (i.notice || values.length === 0) return frame(theme, "DAILY SPEND", i.status, noticeBody(theme, i.notice ?? { kind: "loading" }));

	const top = 38;
	const base = 104;
	const known = values.filter((v): v is number => v !== null);
	const max = Math.max(...known, (i.budgetRate ?? 0) * 1.25, 0.01);
	const slot = INNER / values.length;
	const barW = Math.max(1.5, Math.round((slot - 1) * 10) / 10);
	const body: string[] = [`<line x1="${MARGIN}" y1="${base + 0.75}" x2="${KEY_SIZE - MARGIN}" y2="${base + 0.75}" stroke="${theme.text}" stroke-opacity="0.35" stroke-width="1.5"/>`];
	values.forEach((v, k) => {
		const x = Math.round((MARGIN + k * slot + (slot - barW) / 2) * 10) / 10;
		if (v === null) {
			body.push(`<rect x="${x}" y="${base - 2}" width="${barW}" height="2" fill="${theme.text}" fill-opacity="0.25"/>`);
			return;
		}
		const h = Math.max(1.5, Math.round(((v / max) * (base - top)) * 10) / 10);
		body.push(`<rect x="${x}" y="${Math.round((base - h) * 10) / 10}" width="${barW}" height="${h}" fill="${theme[sparkLevel(v, i.budgetRate)]}"/>`);
	});
	if (i.budgetRate) {
		const y = Math.round((base - (i.budgetRate / max) * (base - top)) * 10) / 10;
		body.push(`<line x1="${MARGIN}" y1="${y}" x2="${KEY_SIZE - MARGIN}" y2="${y}" stroke="${theme.text}" stroke-width="1.5" stroke-dasharray="3 3"/>`);
	}
	const avg = known.reduce((a, b) => a + b, 0) / known.length;
	body.push(fitText(BOTTOM_Y, 15, 600, `avg ${formatAmount(avg)}/day`, fill(theme.text)));
	return frame(theme, "DAILY SPEND", i.status, body);
}
