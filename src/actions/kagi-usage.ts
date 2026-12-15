import streamDeck, {
	action,
	type DidReceiveSettingsEvent,
	type KeyAction,
	type KeyDownEvent,
	SingletonAction,
	type WillAppearEvent,
	type WillDisappearEvent,
} from "@elgato/streamdeck";

import { runKagiUsage } from "../kagi-runner";
import { type KeyState, renderKeySvg, toDataUri } from "../render";
import { type KagiSettings, resolveSettings } from "../settings";
import { daysUntil } from "../usage";

const logger = streamDeck.logger.createScope("KagiUsage");

/** Per-key state. Each key instance has its own timer and in-flight flag. */
type Instance = {
	action: KeyAction<KagiSettings>;
	settings: KagiSettings;
	timer: NodeJS.Timeout | undefined;
	intervalMinutes: number;
	inFlight: boolean;
	/** Set after a failed refresh, cleared after a good one. */
	failed: boolean;
};

@action({ UUID: "com.ian.kagi-usage.usage" })
export class KagiUsageAction extends SingletonAction<KagiSettings> {
	private readonly instances = new Map<string, Instance>();

	override async onWillAppear(ev: WillAppearEvent<KagiSettings>): Promise<void> {
		if (!ev.action.isKey()) return;

		const inst: Instance = {
			action: ev.action,
			settings: { ...ev.payload.settings },
			timer: undefined,
			intervalMinutes: 0,
			inFlight: false,
			failed: false,
		};
		this.instances.set(ev.action.id, inst);

		await this.draw(inst);
		this.schedule(inst);
		void this.refresh(ev.action.id);
	}

	override onWillDisappear(ev: WillDisappearEvent<KagiSettings>): void {
		const inst = this.instances.get(ev.action.id);
		if (inst?.timer) clearInterval(inst.timer);
		this.instances.delete(ev.action.id);
	}

	override async onKeyDown(ev: KeyDownEvent<KagiSettings>): Promise<void> {
		await this.refresh(ev.action.id);
	}

	override async onDidReceiveSettings(ev: DidReceiveSettingsEvent<KagiSettings>): Promise<void> {
		const inst = this.instances.get(ev.action.id);
		if (!inst) return;
		// Keep our latest reading if the Property Inspector sends an older copy.
		const lastGood = inst.settings.lastGood;
		inst.settings = { ...ev.payload.settings };
		if (lastGood && !inst.settings.lastGood) inst.settings.lastGood = lastGood;
		else if (lastGood && inst.settings.lastGood && inst.settings.lastGood.at < lastGood.at) inst.settings.lastGood = lastGood;

		this.schedule(inst);
		await this.draw(inst);
	}

	/** (Re)starts the key's timer if the interval has changed. */
	private schedule(inst: Instance): void {
		const { intervalMinutes } = resolveSettings(inst.settings);
		if (inst.timer && inst.intervalMinutes === intervalMinutes) return;
		if (inst.timer) clearInterval(inst.timer);
		inst.intervalMinutes = intervalMinutes;
		const id = inst.action.id;
		inst.timer = setInterval(() => void this.refresh(id), intervalMinutes * 60_000);
		logger.debug(`Key ${id}: refreshing every ${intervalMinutes} min`);
	}

	private keyState(inst: Instance): KeyState {
		const s = resolveSettings(inst.settings);
		const thresholds = { warnPct: s.warnPct, critPct: s.critPct };
		const updating = inst.inFlight;
		const last = s.lastGood;
		if (inst.failed) return { kind: "error", thresholds, updating, last: last && { usedUsd: last.usedUsd, percent: last.percent } };
		// Days are worked out at draw time, so the count stays right between refreshes.
		if (last) return { kind: "ok", usedUsd: last.usedUsd, percent: last.percent, daysLeft: daysUntil(last.nextRenewal), thresholds, updating };
		return { kind: "loading", updating };
	}

	private async draw(inst: Instance): Promise<void> {
		if (this.instances.get(inst.action.id) !== inst) return; // key has gone
		try {
			await inst.action.setImage(toDataUri(renderKeySvg(this.keyState(inst))));
		} catch (e) {
			logger.warn(`setImage failed: ${(e as Error).message}`);
		}
	}

	private async refresh(id: string): Promise<void> {
		const inst = this.instances.get(id);
		if (!inst) return;
		if (inst.inFlight) {
			logger.debug(`Key ${id}: refresh already running, skipped`);
			return;
		}

		inst.inFlight = true;
		await this.draw(inst);

		const { exePath } = resolveSettings(inst.settings);
		try {
			const result = await runKagiUsage(exePath);
			if (result.stderr) logger.warn(`kagi stderr: ${result.stderr}`);

			if (result.ok) {
				const { plan, usedUsd, limitUsd, percent, nextRenewal } = result.usage;
				inst.failed = false;
				inst.settings = { ...inst.settings, lastGood: { plan, usedUsd, limitUsd, percent, nextRenewal, at: new Date().toISOString() } };
				logger.info(`Key ${id}: ${plan ?? "?"} $${usedUsd} of $${limitUsd} (${percent.toFixed(1)} %), renews ${nextRenewal ?? "?"}`);
				if (this.instances.get(id) === inst) await inst.action.setSettings(inst.settings);
			} else {
				inst.failed = true;
				logger.error(`Key ${id}: refresh failed (${exePath} usage): ${result.error}`);
				if (this.instances.get(id) === inst) await inst.action.showAlert();
			}
		} catch (e) {
			inst.failed = true;
			logger.error(`Key ${id}: unexpected error: ${(e as Error).stack ?? e}`);
			if (this.instances.get(id) === inst) await inst.action.showAlert().catch(() => undefined);
		} finally {
			inst.inFlight = false;
			await this.draw(inst);
		}
	}
}
