/**
 * Per-key settings. Values from the Property Inspector arrive as strings, so everything is
 * normalised here before use.
 */

/** Bare name: looked up on PATH. kagi-cli's installer and releases produce kagi.exe. */
export const DEFAULT_EXE_PATH = "kagi.exe";
export const DEFAULT_INTERVAL_MINUTES = 10;
export const DEFAULT_WARN_PCT = 75;
export const DEFAULT_CRIT_PCT = 90;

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
	lastGood?: LastGood;
};

export type ResolvedSettings = {
	exePath: string;
	intervalMinutes: number;
	warnPct: number;
	critPct: number;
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

function isLastGood(value: unknown): value is LastGood {
	if (typeof value !== "object" || value === null) return false;
	const v = value as Record<string, unknown>;
	return typeof v.usedUsd === "number" && typeof v.limitUsd === "number" && typeof v.percent === "number";
}

export function resolveSettings(raw: KagiSettings | undefined): ResolvedSettings {
	const s = raw ?? {};
	const exePath = typeof s.exePath === "string" && s.exePath.trim() !== "" ? s.exePath.trim() : DEFAULT_EXE_PATH;

	const interval = toNumber(s.intervalMinutes);
	const intervalMinutes = interval === undefined ? DEFAULT_INTERVAL_MINUTES : Math.max(1, interval);

	const clampPct = (v: number | undefined, fallback: number) => (v === undefined ? fallback : Math.min(1000, Math.max(0, v)));
	const warnPct = clampPct(toNumber(s.warnPct), DEFAULT_WARN_PCT);
	const critPct = clampPct(toNumber(s.critPct), DEFAULT_CRIT_PCT);

	return { exePath, intervalMinutes, warnPct, critPct, lastGood: isLastGood(s.lastGood) ? s.lastGood : undefined };
}
