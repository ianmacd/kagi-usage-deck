/**
 * Per-key settings. Values from the Property Inspector arrive as strings, so everything is
 * normalised here before use.
 */

import { DEFAULT_RUNS_OUT_WARN_DAYS } from "./forecast";

/** Bare name: looked up on PATH. kagi-cli's installer and releases produce kagi.exe. */
export const DEFAULT_EXE_PATH = "kagi.exe";
export const DEFAULT_INTERVAL_MINUTES = 10;
export const DEFAULT_WARN_PCT = 75;
export const DEFAULT_CRIT_PCT = 90;

export type Background = "yellow" | "graphite";
export const DEFAULT_BACKGROUND: Background = "yellow";

/** What the burn-rate key shows; a short press cycles through them in this order. */
export const BURN_MODES = ["avg", "7d", "30d"] as const;
export type BurnMode = (typeof BURN_MODES)[number];

/** The last successful reading, kept so that a temporary failure doesn't lose the display. */
export type LastGood = {
	plan: string | null;
	usedUsd: number;
	limitUsd: number;
	percent: number;
	/** Renewal date "YYYY-MM-DD"; absent in readings saved before this field existed. */
	nextRenewal?: string | null;
	/** ISO timestamp of the reading. */
	at: string;
};

/** Settings as stored by Stream Deck (raw: may be strings, missing or nonsense). */
export type KagiSettings = {
	exePath?: string;
	intervalMinutes?: number | string;
	warnPct?: number | string;
	critPct?: number | string;
	/** Runs-out key: amber when the credit runs out within this many days of renewal. */
	warnDays?: number | string;
	background?: string;
	burnMode?: string;
	/** Kept per key by version 0.1; now read once and moved to the shared store. */
	lastGood?: LastGood;
};

export type ResolvedSettings = {
	exePath: string;
	intervalMinutes: number;
	warnPct: number;
	critPct: number;
	warnDays: number;
	background: Background;
	burnMode: BurnMode;
	lastGood: LastGood | undefined;
};

function toNumber(value: unknown): number | undefined {
	if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
	if (typeof value === "string" && value.trim() !== "") {
		const n = Number(value.trim());
		return Number.isFinite(n) ? n : undefined;
	}
	return undefined;
}

export function isLastGood(value: unknown): value is LastGood {
	if (typeof value !== "object" || value === null) return false;
	const v = value as Record<string, unknown>;
	return typeof v.usedUsd === "number" && typeof v.limitUsd === "number" && typeof v.percent === "number" && typeof v.at === "string";
}

export function resolveSettings(raw: KagiSettings | undefined): ResolvedSettings {
	const s = raw ?? {};
	const exePath = typeof s.exePath === "string" && s.exePath.trim() !== "" ? s.exePath.trim() : DEFAULT_EXE_PATH;

	const interval = toNumber(s.intervalMinutes);
	const intervalMinutes = interval === undefined ? DEFAULT_INTERVAL_MINUTES : Math.max(1, interval);

	const clampPct = (v: number | undefined, fallback: number) => (v === undefined ? fallback : Math.min(1000, Math.max(0, v)));
	const warnPct = clampPct(toNumber(s.warnPct), DEFAULT_WARN_PCT);
	const critPct = clampPct(toNumber(s.critPct), DEFAULT_CRIT_PCT);

	const days = toNumber(s.warnDays);
	const warnDays = days === undefined ? DEFAULT_RUNS_OUT_WARN_DAYS : Math.min(3650, Math.max(0, Math.round(days)));

	const background: Background = s.background === "graphite" ? "graphite" : DEFAULT_BACKGROUND;
	const burnMode: BurnMode = (BURN_MODES as readonly string[]).includes(s.burnMode ?? "") ? (s.burnMode as BurnMode) : "avg";

	return { exePath, intervalMinutes, warnPct, critPct, warnDays, background, burnMode, lastGood: isLastGood(s.lastGood) ? s.lastGood : undefined };
}

/** Executables are shared by path; Windows paths are case-insensitive. */
export function exeKey(exePath: string): string {
	return exePath.trim().toLowerCase();
}
