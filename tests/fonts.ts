import { existsSync } from "node:fs";

import type { ResvgRenderOptions } from "@resvg/resvg-js";

/** Regular, Semibold and Bold: the Segoe UI weights the keys use. */
const SEGOE_UI = ["segoeui.ttf", "seguisb.ttf", "segoeuib.ttf"].map((f) => `${process.env.WINDIR ?? "C:\\Windows"}\\Fonts\\${f}`);

/**
 * Fonts for measuring text. Loading every system font takes about 0.2 s each time, so only Segoe
 * UI's own files are loaded where they exist.
 */
export const MEASURING_FONTS: ResvgRenderOptions["font"] = SEGOE_UI.every((f) => existsSync(f))
	? { loadSystemFonts: false, fontFiles: SEGOE_UI, defaultFontFamily: "Segoe UI" }
	: { loadSystemFonts: true };
