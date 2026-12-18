/**
 * The shared reading. Every key that uses the same executable shares one `kagi usage` call,
 * one timer and one history, so adding keys doesn't add calls.
 *
 * - Calls never overlap: a refresh while one is running waits for that one.
 * - The timer for an executable runs at the shortest interval of the keys that use it.
 * - The last good reading and the daily history are kept in the plugin's global settings.
 *
 * Stream Deck APIs are passed in, so this can be unit tested.
 */

import { type BillingPeriod, localToday, toBillingPeriod } from "./forecast";
import { type DayReading, recordReading, sanitiseHistory } from "./history";
import type { RunResult } from "./kagi-runner";
import { exeKey, isLastGood, type LastGood } from "./settings";

/** What the plugin keeps in Stream Deck's global settings. */
export type GlobalSettings = {
	billingPeriod?: string;
	/** Incremented on every save, so an older copy sent back by a Property Inspector can be spotted. */
	rev?: number;
	exes?: Record<string, { lastGood?: LastGood; history?: DayReading[] }>;
};

export type ExeView = {
	lastGood: LastGood | undefined;
	history: DayReading[];
	/** The latest refresh failed. */
	failed: boolean;
	/** A refresh is running. */
	updating: boolean;
};

export type StoreEvent = { exe: string; kind: "changed" | "failed" };

export type Logger = { debug(m: string): void; info(m: string): void; warn(m: string): void; error(m: string): void };

export type StoreDeps = {
	run(exePath: string): Promise<RunResult>;
	save(settings: GlobalSettings): Promise<void>;
	now?(): Date;
	log?: Logger;
};

/** A key appearing doesn't refresh if the reading is younger than this. */
export const FRESH_MS = 60_000;

type Entry = {
	exePath: string;
	lastGood: LastGood | undefined;
	history: DayReading[];
	failed: boolean;
	inFlight: Promise<boolean> | undefined;
	timer: ReturnType<typeof setInterval> | undefined;
	timerMinutes: number;
};

const silent: Logger = { debug() {}, info() {}, warn() {}, error() {} };

export class UsageStore {
	private readonly entries = new Map<string, Entry>();
	private readonly watchers = new Map<string, { exe: string; minutes: number }>();
	private readonly listeners = new Set<(e: StoreEvent) => void>();
	private rev = 0;
	/** Nothing is saved until the saved state has been loaded, so it can't be overwritten with nothing. */
	private loaded = false;
	private resolveReady!: () => void;
	/** Resolves once the saved state has been loaded. */
	readonly ready: Promise<void> = new Promise((r) => (this.resolveReady = r));
	billingPeriod: BillingPeriod = "yearly";

	constructor(private readonly deps: StoreDeps) {}

	private get log(): Logger {
		return this.deps.log ?? silent;
	}

	private now(): Date {
		return this.deps.now?.() ?? new Date();
	}

	/** Loads the saved state. Call once at start-up. */
	load(saved: GlobalSettings | undefined): void {
		const g = saved ?? {};
		this.billingPeriod = toBillingPeriod(g.billingPeriod);
		this.rev = typeof g.rev === "number" ? g.rev : 0;
		for (const [key, data] of Object.entries(g.exes ?? {})) {
			const entry = this.entry(key);
			if (isLastGood(data?.lastGood)) entry.lastGood = data.lastGood;
			entry.history = sanitiseHistory(data?.history);
		}
		this.loaded = true;
		this.resolveReady();
	}

	/**
	 * Global settings sent by a Property Inspector. Only the billing period comes from there; if
	 * its copy of the history is older than ours, ours is saved again.
	 */
	onGlobalSettings(g: GlobalSettings): void {
		if (!this.loaded) return;
		const period = toBillingPeriod(g.billingPeriod);
		if (period !== this.billingPeriod) {
			this.billingPeriod = period;
			this.log.info(`Billing period: ${period}`);
			for (const exe of this.entries.keys()) this.emit({ exe, kind: "changed" });
		}
		if ((g.rev ?? 0) < this.rev || g.billingPeriod !== this.billingPeriod) void this.save();
	}

	subscribe(listener: (e: StoreEvent) => void): () => void {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}

	view(exePath: string): ExeView {
		const e = this.entries.get(exeKey(exePath));
		return { lastGood: e?.lastGood, history: e?.history ?? [], failed: e?.failed ?? false, updating: !!e?.inFlight };
	}

	/** Takes a reading kept by an older version in a key's own settings, if it is newer than ours. */
	adopt(exePath: string, lastGood: LastGood): void {
		const entry = this.entry(exePath);
		if (entry.lastGood && entry.lastGood.at >= lastGood.at) return;
		entry.lastGood = lastGood;
		void this.save();
	}

	/** A key using `exePath` that wants refreshing every `minutes`. */
	watch(keyId: string, exePath: string, minutes: number): void {
		const old = this.watchers.get(keyId);
		this.watchers.set(keyId, { exe: exeKey(exePath), minutes });
		this.entry(exePath);
		if (old && old.exe !== exeKey(exePath)) this.reschedule(old.exe);
		this.reschedule(exeKey(exePath));
	}

	unwatch(keyId: string): void {
		const old = this.watchers.get(keyId);
		this.watchers.delete(keyId);
		if (old) this.reschedule(old.exe);
	}

	/** Refreshes unless the reading is recent and good. For keys appearing. */
	async refreshIfStale(exePath: string): Promise<void> {
		const e = this.entries.get(exeKey(exePath));
		const age = e?.lastGood ? this.now().getTime() - Date.parse(e.lastGood.at) : Infinity;
		if (e && !e.failed && age < FRESH_MS) return;
		await this.refresh(exePath);
	}

	/** Runs `kagi usage` once for this executable; joins a run already in progress. */
	refresh(exePath: string): Promise<boolean> {
		const entry = this.entry(exePath);
		if (entry.inFlight) {
			this.log.debug(`${exePath}: refresh already running, joined`);
			return entry.inFlight;
		}
		const key = exeKey(exePath);
		entry.inFlight = this.run(entry).finally(() => {
			entry.inFlight = undefined;
			this.emit({ exe: key, kind: entry.failed ? "failed" : "changed" });
		});
		this.emit({ exe: key, kind: "changed" });
		return entry.inFlight;
	}

	/** Stops all timers. */
	dispose(): void {
		for (const e of this.entries.values()) if (e.timer) clearInterval(e.timer);
	}

	private async run(entry: Entry): Promise<boolean> {
		const { exePath } = entry;
		try {
			const result = await this.deps.run(exePath);
			if (result.stderr) this.log.warn(`kagi stderr: ${result.stderr}`);
			if (!result.ok) {
				entry.failed = true;
				this.log.error(`Refresh failed (${exePath} usage): ${result.error}`);
				return false;
			}
			const { plan, usedUsd, limitUsd, percent, nextRenewal, usagePeriod } = result.usage;
			const now = this.now();
			entry.failed = false;
			entry.lastGood = { plan, usedUsd, limitUsd, percent, nextRenewal, at: now.toISOString() };
			entry.history = recordReading(entry.history, localToday(now), usedUsd);
			this.log.info(
				`${plan ?? "?"} $${usedUsd} of $${limitUsd} (${percent.toFixed(1)} %), renews ${nextRenewal ?? "?"}` +
					`${usagePeriod ? `, usage period "${usagePeriod}"` : ""}; ${entry.history.length} day(s) of history`,
			);
			await this.save();
			return true;
		} catch (e) {
			entry.failed = true;
			this.log.error(`Unexpected error refreshing ${exePath}: ${(e as Error).stack ?? e}`);
			return false;
		}
	}

	private async save(): Promise<void> {
		if (!this.loaded) return;
		const exes: NonNullable<GlobalSettings["exes"]> = {};
		for (const [key, e] of this.entries) {
			if (e.lastGood || e.history.length) exes[key] = { lastGood: e.lastGood, history: e.history };
		}
		try {
			await this.deps.save({ billingPeriod: this.billingPeriod, rev: ++this.rev, exes });
		} catch (e) {
			this.log.warn(`Saving global settings failed: ${(e as Error).message}`);
		}
	}

	private entry(exePath: string): Entry {
		const key = exeKey(exePath);
		let e = this.entries.get(key);
		if (!e) {
			e = { exePath: exePath.trim(), lastGood: undefined, history: [], failed: false, inFlight: undefined, timer: undefined, timerMinutes: 0 };
			this.entries.set(key, e);
		}
		return e;
	}

	/** One timer per executable, at the shortest interval of the keys using it; none if unused. */
	private reschedule(key: string): void {
		const e = this.entries.get(key);
		if (!e) return;
		const minutes = Math.min(...[...this.watchers.values()].filter((w) => w.exe === key).map((w) => w.minutes));
		if (!Number.isFinite(minutes)) {
			if (e.timer) clearInterval(e.timer);
			e.timer = undefined;
			e.timerMinutes = 0;
			return;
		}
		if (e.timer && e.timerMinutes === minutes) return;
		if (e.timer) clearInterval(e.timer);
		e.timerMinutes = minutes;
		e.timer = setInterval(() => void this.refresh(e.exePath), minutes * 60_000);
		this.log.debug(`${e.exePath}: refreshing every ${minutes} min`);
	}

	private emit(ev: StoreEvent): void {
		for (const l of this.listeners) {
			try {
				l(ev);
			} catch (e) {
				this.log.warn(`Listener failed: ${(e as Error).message}`);
			}
		}
	}
}
