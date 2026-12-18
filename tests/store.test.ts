import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { RunResult } from "../src/kagi-runner";
import { type GlobalSettings, type StoreEvent, UsageStore } from "../src/store";

const usage = (usedUsd: number): RunResult => ({
	ok: true,
	stderr: "",
	usage: { plan: "Family", usedUsd, limitUsd: 540, percent: (usedUsd / 540) * 100, nextRenewal: "2027-11-10", usagePeriod: null },
});

function setup(initial: GlobalSettings = {}) {
	let release: (r: RunResult) => void = () => undefined;
	const run = vi.fn((_exe: string) => new Promise<RunResult>((r) => (release = r)));
	const saved: GlobalSettings[] = [];
	const now = { value: new Date(2026, 11, 18, 12) };
	const store = new UsageStore({ run, save: async (g) => void saved.push(structuredClone(g)), now: () => now.value });
	const events: StoreEvent[] = [];
	store.subscribe((e) => events.push(e));
	store.load(initial);
	return { store, run, saved, events, now, finish: (r: RunResult) => release(r) };
}

describe("UsageStore", () => {
	beforeEach(() => vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] }));
	afterEach(() => vi.useRealTimers());

	it("makes one call for overlapping refreshes, whatever the executable's case", async () => {
		const { store, run, finish } = setup();
		const a = store.refresh("kagi.exe");
		const b = store.refresh("KAGI.EXE");
		expect(run).toHaveBeenCalledTimes(1);
		expect(store.view("kagi.exe").updating).toBe(true);
		finish(usage(40));
		expect(await a).toBe(true);
		expect(await b).toBe(true);
		expect(store.view("Kagi.exe")).toMatchObject({ updating: false, failed: false, lastGood: { usedUsd: 40 } });
	});

	it("keeps separate readings for separate executables", async () => {
		const { store, run } = setup();
		void store.refresh("kagi.exe");
		void store.refresh("C:\\other\\kagi.exe");
		expect(run).toHaveBeenCalledTimes(2);
	});

	it("records daily history and saves it with the billing period", async () => {
		const { store, saved, finish, now } = setup();
		let p = store.refresh("kagi.exe");
		finish(usage(40));
		await p;
		now.value = new Date(2026, 11, 18, 18);
		p = store.refresh("kagi.exe");
		finish(usage(41));
		await p;
		now.value = new Date(2026, 11, 19, 9);
		p = store.refresh("kagi.exe");
		finish(usage(42.5));
		await p;
		expect(store.view("kagi.exe").history).toEqual([{ d: "2026-12-18", u: 41 }, { d: "2026-12-19", u: 42.5 }]);
		expect(saved.at(-1)).toMatchObject({ billingPeriod: "yearly", rev: 3, exes: { "kagi.exe": { history: [{ u: 41 }, { u: 42.5 }] } } });
	});

	it("keeps the last good reading after a failure, and reports it", async () => {
		const { store, events, finish } = setup({ exes: { "kagi.exe": { lastGood: { plan: null, usedUsd: 9, limitUsd: 540, percent: 1.7, at: "2026-12-18T09:00:00Z" } } } });
		const p = store.refresh("kagi.exe");
		finish({ ok: false, error: "boom", stderr: "" });
		expect(await p).toBe(false);
		expect(store.view("kagi.exe")).toMatchObject({ failed: true, lastGood: { usedUsd: 9 } });
		expect(events.at(-1)).toEqual({ exe: "kagi.exe", kind: "failed" });
	});

	it("runs one timer per executable, at the shortest interval of its keys", async () => {
		const { store, run } = setup();
		store.watch("k1", "kagi.exe", 10);
		store.watch("k2", "kagi.exe", 5);
		vi.advanceTimersByTime(5 * 60_000);
		expect(run).toHaveBeenCalledTimes(1);
		store.unwatch("k2");
		vi.advanceTimersByTime(5 * 60_000);
		expect(run).toHaveBeenCalledTimes(1); // still in flight: joined, not repeated
		store.unwatch("k1");
	});

	it("stops the timer when no key uses the executable", () => {
		const { store, run } = setup();
		store.watch("k1", "kagi.exe", 1);
		store.unwatch("k1");
		vi.advanceTimersByTime(10 * 60_000);
		expect(run).not.toHaveBeenCalled();
	});

	it("doesn't refresh on appear when the reading is fresh", async () => {
		const { store, run, finish, now } = setup();
		const p = store.refresh("kagi.exe");
		finish(usage(40));
		await p;
		await store.refreshIfStale("kagi.exe");
		expect(run).toHaveBeenCalledTimes(1);
		now.value = new Date(now.value.getTime() + 61_000);
		void store.refreshIfStale("kagi.exe");
		expect(run).toHaveBeenCalledTimes(2);
	});

	it("takes the billing period from the Property Inspector and redraws", () => {
		const { store, events } = setup({ billingPeriod: "yearly", rev: 5 });
		store.watch("k", "kagi.exe", 10);
		store.onGlobalSettings({ billingPeriod: "monthly", rev: 5 });
		expect(store.billingPeriod).toBe("monthly");
		expect(events).toContainEqual({ exe: "kagi.exe", kind: "changed" });
		store.unwatch("k");
	});

	it("saves its own history again when a Property Inspector sends back an older copy", async () => {
		const { store, saved } = setup({ billingPeriod: "yearly", rev: 7, exes: { "kagi.exe": { history: [{ d: "2026-12-18", u: 40 }] } } });
		store.onGlobalSettings({ billingPeriod: "monthly", rev: 3, exes: {} });
		await Promise.resolve();
		expect(saved.at(-1)).toMatchObject({ billingPeriod: "monthly", rev: 8, exes: { "kagi.exe": { history: [{ u: 40 }] } } });
	});

	it("never saves before the saved state has loaded", async () => {
		const saved: GlobalSettings[] = [];
		const store = new UsageStore({ run: async () => usage(1), save: async (g) => void saved.push(g) });
		await store.refresh("kagi.exe");
		store.onGlobalSettings({ billingPeriod: "monthly" });
		expect(saved).toEqual([]);
	});

	it("adopts a reading kept in a key's settings by version 0.1 if it is newer", () => {
		const { store } = setup({ exes: { "kagi.exe": { lastGood: { plan: null, usedUsd: 9, limitUsd: 540, percent: 1.7, at: "2026-12-18T09:00:00Z" } } } });
		store.adopt("kagi.exe", { plan: null, usedUsd: 5, limitUsd: 540, percent: 1, at: "2026-12-01T09:00:00Z" });
		expect(store.view("kagi.exe").lastGood?.usedUsd).toBe(9);
		store.adopt("kagi.exe", { plan: null, usedUsd: 12, limitUsd: 540, percent: 2.2, at: "2026-12-18T10:00:00Z" });
		expect(store.view("kagi.exe").lastGood?.usedUsd).toBe(12);
	});
});
