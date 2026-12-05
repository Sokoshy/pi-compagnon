/**
 * State discovery — port of vibe-wise `hooks/session_start.py` (MIT, Noah Kim):
 * find the learner's notes dir without ever crossing a Git boundary, and
 * whether the profile turns learning on. Pure module.
 * Contract: doc/03-ETAT-APPRENANT.md (§Discovery, §Restore).
 * Constraints (doc/09): `node:*` built-ins only, no pi/TypeBox import, no side
 * effect, never throws — learning must never prevent a session from starting.
 */

import fs from "node:fs";
import path from "node:path";

export const STATE_DIR_NAME = ".compagnon";
/** Legacy state directory name (vibe-wise); used in place, never migrated. */
export const LEGACY_STATE_DIR_NAME = ".sensible-vibes";

export const STATE_DIR_NAMES: readonly string[] = [STATE_DIR_NAME, LEGACY_STATE_DIR_NAME];

export interface StateDirInfo {
  /** Absolute path of the state directory (`.compagnon/` or `.sensible-vibes/`). */
  dir: string;
  /** `true` for legacy `.sensible-vibes/`, `false` for `.compagnon/`. */
  legacy: boolean;
}

const PAUSED_LINE = /^Learning mode:\s*paused\s*$/i;

/** Pending-decision heading: any title starting with `Pending` (case-insensitive). */
const PENDING_HEADING = /^##\s+Pending/i;

/** Split like Python text mode: `\r\n`, a lone `\r` and `\n` all end a line. */
function splitLines(text: string): string[] {
  return text.split(/\r\n|\r|\n/);
}

/**
 * Absolute path for `cwd`, following symlinks when the path exists (the hook
 * resolved its `cwd` before discovery); lexical resolve for paths that do not exist yet.
 */
function baseDir(cwd: string): string {
  const resolved = path.resolve(cwd);
  try {
    return fs.realpathSync(resolved);
  } catch {
    return resolved;
  }
}

function lstatOrNull(target: string): fs.Stats | null {
  try {
    return fs.lstatSync(target);
  } catch {
    return null;
  }
}

/** Python's `Path.exists() or Path.is_symlink()`: present, broken link included. */
function entryPresent(target: string): boolean {
  if (fs.existsSync(target)) return true;
  const lst = lstatOrNull(target);
  return lst !== null && lst.isSymbolicLink();
}

export function gitRoot(cwd: string): string | null {
  try {
    let dir = baseDir(cwd);
    for (;;) {
      // A `.git` directory (normal repository) or file (worktree / submodule).
      if (fs.existsSync(path.join(dir, ".git"))) return dir;
      const parent = path.dirname(dir);
      if (parent === dir) return null;
      dir = parent;
    }
  } catch {
    return null;
  }
}

/**
 * Candidate dirs, nearest first, bounded by the Git root (inclusive); without
 * Git only the starting folder — walking up could adopt an unrelated parent's notes.
 */
function candidates(cwd: string, root: string | null): string[] {
  const out: string[] = [];
  let dir = cwd;
  for (;;) {
    out.push(dir);
    if (root === null || dir === root) return out;
    const parent = path.dirname(dir);
    // Defensive: cwd outside the reported root (or a dangling path) must not
    // make discovery walk past the project boundary.
    if (parent === dir) return [cwd];
    dir = parent;
  }
}

/**
 * Nearest learner-state dir within the Git boundary, or `null`: the first level
 * holding either name stops the search even when unusable (a parent could
 * silently load another project's profile); a symlinked state dir is refused (doc/03 §4).
 */
export function discoverStateDir(cwd: string): StateDirInfo | null {
  try {
    const start = baseDir(cwd);
    const root = gitRoot(start);
    for (const directory of candidates(start, root)) {
      for (const name of STATE_DIR_NAMES) {
        const state = path.join(directory, name);
        if (!entryPresent(state)) continue;
        const lst = lstatOrNull(state);
        if (lst === null || lst.isSymbolicLink() || !lst.isDirectory()) return null;
        return { dir: state, legacy: name === LEGACY_STATE_DIR_NAME };
      }
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Is the learner profile active (port of `profile_is_active`)? Symlink,
 * non-file, unreadable, invalid UTF-8 or empty → false; a `Learning mode: paused`
 * line anywhere in the file → false.
 */
export function profileIsActive(profilePath: string): boolean {
  try {
    const lst = fs.lstatSync(profilePath);
    if (lst.isSymbolicLink()) return false;
    const stat = fs.statSync(profilePath);
    if (!stat.isFile()) return false;
    // Bounded read: a giant profile is not an active one.
    if (stat.size > 1024 * 1024) return false;
    const bytes = fs.readFileSync(profilePath);
    // Fatal UTF-8 decode, like Python's strict text mode: undecodable bytes are
    // not evidence of active learning. `ignoreBOM` keeps a leading U+FEFF (Python does not strip it either).
    const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
    let hasContent = false;
    // Scan the whole file: a paused marker can appear after a long profile.
    for (const line of splitLines(text)) {
      if (line.trim() !== "") hasContent = true;
      if (PAUSED_LINE.test(line)) return false;
    }
    return hasContent;
  } catch {
    return false;
  }
}

const BUILDER_LINE = /^Builder:\s*(\S+)(?:\s+(.+?))?\s*$/i;

/** Per-project builder override read from `.compagnon/profile.md`. */
export type ProjectBuilderMode = "auto" | "hc" | "subagent" | "external";
export interface ProjectBuilder {
  mode: ProjectBuilderMode;
  external?: string;
}

/**
 * Per-project builder override from `profile.md` (doc/03, doc/07): the FIRST
 * `Builder:` line wins; `auto|hc|subagent` select the internal adapters,
 * `external <name>` delegates approved steps to an external orchestrator.
 * Any other value, a missing file, a symlink or an unreadable file → `null`
 * (fail-open: the global config applies). Same guards as `profileIsActive`.
 */
export function readProjectBuilder(profilePath: string): ProjectBuilder | null {
  try {
    const lst = fs.lstatSync(profilePath);
    if (lst.isSymbolicLink()) return null;
    const stat = fs.statSync(profilePath);
    if (!stat.isFile() || stat.size > 1024 * 1024) return null;
    const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(fs.readFileSync(profilePath));
    for (const line of splitLines(text)) {
      const m = BUILDER_LINE.exec(line);
      if (!m) continue;
      const mode = m[1].toLowerCase();
      if (mode === "auto" || mode === "hc" || mode === "subagent") return { mode };
      if (mode === "external") {
        const name = (m[2] ?? "").trim();
        return name ? { mode: "external", external: name } : { mode: "external" };
      }
      return null; // unknown value → fail-open, global config applies
    }
    return null;
  } catch {
    return null;
  }
}
/** Fresh state: `.compagnon/` at the Git root, or in `cwd` without Git (doc/03, SKILL.md §Locate state). */
export function defaultStateDir(cwd: string): string {
  const start = baseDir(cwd);
  const root = gitRoot(start);
  return path.join(root === null ? start : root, STATE_DIR_NAME);
}

/**
 * Does `progress.md` hold a pending-decision heading (any title starting with
 * `Pending`, case-insensitive)? Missing or unreadable → false.
 */
export function hasPendingDecision(progressPath: string): boolean {
  try {
    // Bounded read: a giant progress file has no heading.
    if (fs.statSync(progressPath).size > 2 * 1024 * 1024) return false;
    const bytes = fs.readFileSync(progressPath);
    // Lenient decoding here: a heading is ASCII, and a stray invalid byte must
    // not hide a pending decision that still awaits an answer.
    const text = new TextDecoder("utf-8").decode(bytes);
    return splitLines(text).some((line) => PENDING_HEADING.test(line));
  } catch {
    return false;
  }
}
