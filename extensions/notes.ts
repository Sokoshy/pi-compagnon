/**
 * pi-compagnon — extensions/notes.ts
 * ==================================
 * Mechanical writes into the learner's project notes (`progress.md`,
 * `profile.md`), extracted from index.ts so they are testable directly.
 *
 * Two operations, one contract each:
 * - `appendBuildLog(progressPath, line)`: merges a dated line under the
 *   `## Build log` section (core in capture.ts `mergeBuildLog`), newest
 *   `BUILD_LOG_MAX` entries kept. Never throws, returns nothing.
 * - `setLearningModeLine(profilePath, mode)`: replaces EVERY
 *   `Learning mode:` line (a profile may carry several from an older bug),
 *   or inserts one near the top. Returns false on any failure.
 *
 * Invariants (audit releases M3/M4, doc/09 : never break a session):
 * - never throws: any failure is swallowed by the caller-visible contract
 *   (`appendBuildLog` → no-op, `setLearningModeLine` → false);
 * - symlinks refused: no write-through a planted link (M3);
 * - bounded reads: a giant file is skipped, never read (M4);
 * - STRICT UTF-8: invalid bytes are refused, never repaired into U+FFFD
 *   (a note file the learner edited with another encoding stays untouched);
 * - atomic writes: temp sibling + fsync + rename — a crash never leaves a
 *   truncated note, and readers never see a half-written file.
 *
 * Pure module: `node:*` built-ins plus the relative `./capture.ts`.
 */

import fs from "node:fs";
import path from "node:path";

import { mergeBuildLog } from "./capture.ts";

/** Newest build-log entries kept in progress.md (audit externe F3). */
export const BUILD_LOG_MAX = 30;
/** Largest progress.md accepted (M4: bounded read). */
const PROGRESS_MAX_BYTES = 2 * 1024 * 1024;
/** Largest profile.md accepted (M4: bounded read). */
const PROFILE_MAX_BYTES = 1024 * 1024;

/**
 * Audit release M3: the extension must never write through a symlinked state
 * file (a single approved step could plant a persistent write-through).
 * Returns true when the path is a regular file on disk — no symlink, no
 * missing parent oddities. Fail-open: refusal = skip the mechanical write.
 */
function isRegularFileSync(file: string): boolean {
	try {
		const st = fs.lstatSync(file);
		return st.isFile() && !st.isSymbolicLink();
	} catch {
		return false;
	}
}

/**
 * Strict UTF-8 read: returns `null` (refused) instead of repairing invalid
 * byte sequences into U+FFFD — same fatal decoding as `profileIsActive`
 * (state.ts). A failure to open the file propagates to the caller's try.
 */
function readStrictUtf8(file: string): string | null {
	const bytes = fs.readFileSync(file);
	try {
		return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
	} catch {
		return null;
	}
}

/**
 * Atomic write: a temp sibling (same directory → same filesystem), fsync,
 * then rename over the target. Never in place — a crash leaves the previous
 * file intact, never a truncated one. Temp leftovers are cleaned best effort.
 */
function atomicWriteText(file: string, text: string): void {
	const tmp = path.join(
		path.dirname(file),
		`.${path.basename(file)}.${process.pid}.${Date.now()}.tmp`,
	);
	let created = false;
	try {
		let mode = 0o600;
		try {
			mode = fs.statSync(file).mode & 0o777;
		} catch {
			// New file: keep the private default.
		}
		const fd = fs.openSync(tmp, "w", mode);
		created = true;
		try {
			fs.writeFileSync(fd, text, "utf8");
			fs.fsyncSync(fd);
		} finally {
			fs.closeSync(fd);
		}
		fs.renameSync(tmp, file);
		created = false;
	} finally {
		if (created) {
			try {
				fs.rmSync(tmp, { force: true });
			} catch {
				/* best effort: a stray temp file is inert */
			}
		}
	}
}

/**
 * Append a mechanical build-log line under `## Build log` in progress.md,
 * keeping the newest BUILD_LOG_MAX lines. The learner's semantic notes —
 * every section after `## Build log` included — stay untouched (doc/02: the
 * model owns the topics; this section is generated). Never throws: the build
 * log never breaks the session.
 */
export function appendBuildLog(progressPath: string, line: string): void {
	// Le cœur (fusion, titre en ligne exacte — audit externe F3) vit dans
	// capture.ts `mergeBuildLog` : pur, donc testé directement.
	try {
		if (!isRegularFileSync(progressPath)) return; // M3: no write-through symlinks
		if (fs.statSync(progressPath).size > PROGRESS_MAX_BYTES) return; // M4: bounded read
		const text = readStrictUtf8(progressPath);
		if (text === null) return; // invalid UTF-8 → refused, bytes untouched
		atomicWriteText(progressPath, mergeBuildLog(text, line, BUILD_LOG_MAX));
	} catch {
		// the build log never breaks the session
	}
}

/**
 * Update (or insert, near the top) the `Learning mode:` line of profile.md.
 * ALL existing `Learning mode:` lines are replaced (a profile can carry
 * several from an older bug); the file is rewritten atomically. Returns false
 * on any failure — never throws into a command.
 */
export function setLearningModeLine(profilePath: string, mode: "active" | "paused"): boolean {
	try {
		if (!isRegularFileSync(profilePath)) return false; // M3: no write-through symlinks
		if (fs.statSync(profilePath).size > PROFILE_MAX_BYTES) return false; // M4: bounded read
		const text = readStrictUtf8(profilePath);
		if (text === null) return false; // invalid UTF-8 → refused, bytes untouched
		const line = `Learning mode: ${mode}`;
		if (/^Learning mode:[^\r\n]*$/im.test(text)) {
			// `g` replaces every occurrence; the fresh literal avoids lastIndex state.
			atomicWriteText(profilePath, text.replace(/^Learning mode:[^\r\n]*$/gim, line));
			return true;
		}
		const lines = text.split("\n");
		const insertAt = Math.min(lines.length, 3);
		lines.splice(insertAt, 0, line, "");
		atomicWriteText(profilePath, lines.join("\n"));
		return true;
	} catch {
		return false;
	}
}
