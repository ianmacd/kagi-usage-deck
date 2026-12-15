import { execFile } from "node:child_process";

import { parseUsage, type Usage } from "./usage";

export const KAGI_TIMEOUT_MS = 30_000;

export type RunResult =
	| { ok: true; usage: Usage; stderr: string }
	| { ok: false; error: string; stderr: string };

/**
 * Runs `<exePath> usage` without a shell and parses its JSON output.
 * A non-zero exit code, a timeout or output that won't parse is an error.
 */
export function runKagiUsage(exePath: string, timeoutMs = KAGI_TIMEOUT_MS): Promise<RunResult> {
	return new Promise((resolve) => {
		execFile(
			exePath,
			["usage"],
			{ windowsHide: true, timeout: timeoutMs, shell: false, encoding: "utf8", maxBuffer: 4 * 1024 * 1024 },
			(err, stdout, stderr) => {
				const errText = (stderr ?? "").trim();
				if (err) {
					const e = err as NodeJS.ErrnoException & { killed?: boolean; signal?: string | null; code?: number | string };
					let error: string;
					if (e.killed || e.signal) error = `Timed out after ${timeoutMs / 1000} s`;
					else if (e.code === "ENOENT") error = `Executable not found: ${exePath}${/[\\/]/.test(exePath) ? "" : " (not on PATH)"}`;
					else if (typeof e.code === "number") error = `Exited with code ${e.code}`;
					else error = e.message;
					resolve({ ok: false, error, stderr: errText });
					return;
				}
				const parsed = parseUsage(stdout);
				resolve(parsed.ok ? { ok: true, usage: parsed.usage, stderr: errText } : { ok: false, error: parsed.error, stderr: errText });
			},
		);
	});
}
