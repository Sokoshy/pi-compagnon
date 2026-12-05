/**
 * Mechanical writes into the learner's notes (`progress.md`, `profile.md`):
 * appendBuildLog merges under `## Build log` (core: capture.ts `mergeBuildLog`),
 * setLearningModeLine replaces every `Learning mode:` line. Never throws.
 * Invariants: no write-through symlinks, bounded reads, strict UTF-8 (invalid
 * bytes refused), atomic writes (temp + fsync + rename). Pure: `node:*` +
 * `./capture.ts`. Constraints (doc/09): no pi/TypeBox import, never throws.
 */

import fs from "node:fs";
import path from "node:path";

import { mergeBuildLog } from "./capture.ts";

/** Max build-log entries kept in progress.md. */
export const BUILD_LOG_MAX = 30;
/** Largest progress.md accepted (bounded read). */
const PROGRESS_MAX_BYTES = 2 * 1024 * 1024;
/** Largest profile.md accepted (bounded read). */
const PROFILE_MAX_BYTES = 1024 * 1024;

/**
 * True only for a regular file on disk — never write through a symlinked state
 * file (a single approved step could plant a persistent write-through).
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
 * Strict UTF-8 read: `null` (refused) instead of repairing invalid bytes into
 * U+FFFD — same fatal decoding as `profileIsActive` (state.ts).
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
 * Atomic write: temp sibling (same filesystem) + fsync + rename — a crash
 * leaves the previous file intact, never a truncated one.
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
 * Append a build-log line under `## Build log` (newest BUILD_LOG_MAX kept);
 * the sections after it are the learner's and stay untouched (doc/02: the
 * model owns the topics). Never throws.
 */
export function appendBuildLog(progressPath: string, line: string): void {
	// The merge itself lives in capture.ts `mergeBuildLog` (pure, tested directly).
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
 * Replace EVERY `Learning mode:` line (a profile may carry several), or insert
 * one near the top; atomic rewrite. Returns false on any failure — never throws.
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
