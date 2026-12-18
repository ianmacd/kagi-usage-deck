import streamDeck, {
	type DidReceiveSettingsEvent,
	type KeyAction,
	type KeyDownEvent,
	SingletonAction,
	type WillAppearEvent,
	type WillDisappearEvent,
} from "@elgato/streamdeck";

import { type ActionKind, renderAction } from "../keys";
import { type KagiSettings, exeKey, resolveSettings } from "../settings";
import { store } from "../shared";
import type { StoreEvent } from "../store";
import { toDataUri } from "../svg";

const logger = streamDeck.logger.createScope("Keys");

type Key = { action: KeyAction<KagiSettings>; settings: KagiSettings };

/**
 * Common behaviour for every Kagi key: it draws from the shared store, redraws whenever the store
 * changes, and a press refreshes the shared reading.
 */
export abstract class KagiAction extends SingletonAction<KagiSettings> {
	protected abstract readonly kind: ActionKind;
	protected readonly keys = new Map<string, Key>();

	constructor() {
		super();
		store.subscribe((ev) => void this.onStoreEvent(ev));
	}

	override async onWillAppear(ev: WillAppearEvent<KagiSettings>): Promise<void> {
		if (!ev.action.isKey()) return;
		await store.ready;
		const key: Key = { action: ev.action, settings: { ...ev.payload.settings } };
		this.keys.set(ev.action.id, key);
		const s = resolveSettings(key.settings);
		// Version 0.1 kept the last reading in the key's own settings.
		if (s.lastGood) store.adopt(s.exePath, s.lastGood);
		store.watch(ev.action.id, s.exePath, s.intervalMinutes);
		await this.draw(ev.action.id);
		void store.refreshIfStale(s.exePath);
	}

	override onWillDisappear(ev: WillDisappearEvent<KagiSettings>): void {
		this.keys.delete(ev.action.id);
		store.unwatch(ev.action.id);
	}

	override async onKeyDown(ev: KeyDownEvent<KagiSettings>): Promise<void> {
		await this.refresh(ev.action.id);
	}

	override async onDidReceiveSettings(ev: DidReceiveSettingsEvent<KagiSettings>): Promise<void> {
		const key = this.keys.get(ev.action.id);
		if (!key) return;
		const before = resolveSettings(key.settings).exePath;
		key.settings = { ...ev.payload.settings };
		const s = resolveSettings(key.settings);
		store.watch(ev.action.id, s.exePath, s.intervalMinutes);
		await this.draw(ev.action.id);
		if (exeKey(before) !== exeKey(s.exePath)) void store.refreshIfStale(s.exePath);
	}

	protected async refresh(id: string): Promise<void> {
		const key = this.keys.get(id);
		if (key) await store.refresh(resolveSettings(key.settings).exePath);
	}

	protected async draw(id: string): Promise<void> {
		const key = this.keys.get(id);
		if (!key) return;
		const s = resolveSettings(key.settings);
		const view = store.view(s.exePath);
		try {
			const svg = renderAction(this.kind, s, { ...view, billing: store.billingPeriod });
			await key.action.setImage(toDataUri(svg));
		} catch (e) {
			logger.warn(`Drawing ${this.kind} failed: ${(e as Error).stack ?? e}`);
		}
	}

	private async onStoreEvent(ev: StoreEvent): Promise<void> {
		for (const [id, key] of this.keys) {
			if (exeKey(resolveSettings(key.settings).exePath) !== ev.exe) continue;
			await this.draw(id);
			if (ev.kind === "failed") await key.action.showAlert().catch(() => undefined);
		}
	}
}
