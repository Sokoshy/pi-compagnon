/**
 * Project notes reset — port of vibe-wise `skills/reset/reset.py` (MIT, Noah Kim):
 * preview is read-only, a confirmation is bound to a SHA-256 fingerprint, a
 * complete backup lands before the first write, then each note is replaced by an
 * atomic rename. Pure: `node:*` + `./state.ts`. Contract: doc/03 §Reset, doc/04.
 * Constraints (doc/09): no pi import, no side effect at import; data paths return
 * statuses, a NON-REGULAR note throws like the Python reference.
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { discoverStateDir } from "./state.ts";

/** The three notes this module owns (doc/03). Nothing else is ever written. */
const NOTE_NAMES: readonly string[] = ["profile.md", "progress.md", "project-map.md"];

const BACKUPS_DIR_NAME = "backups";

export interface ResetPreview {
  status: "preview" | "no_notes";
  project?: string;
  state?: string;
  files: string[];
  backupParent?: string;
  fingerprint?: string;
}

export interface ResetResult {
  status: "done" | "failed" | "no_notes" | "stale";
  backupDir?: string;
  error?: string;
}

/**
 * Fresh note contents (port of `FRESH` in reset.py): learning stays active,
 * onboarding restarts from scratch, no event of the previous state survives.
 * A reset is PROJECT-only — the harness-wide learner.md (config.ts
 * `learnerProfilePath()`) is never touched, so global answers are re-read, never
 * re-asked. A new object on every call: callers may mutate it.
 */
export function freshTemplates(): Record<string, string> {
  return {
    "profile.md": [
      "# Learner Profile",
      "",
      "Learning mode: active",
      "Onboarding: incomplete",
      "Onboarding reset: pending",
      "",
      "Remaining onboarding: project situation, stack familiarity, project goal, and domain.",
      "",
    ].join("\n"),
    "progress.md": "# Learning Progress\n\nNo learning events recorded yet.\n",
    "project-map.md": "# Project Map\n\nNot mapped yet. Inspect the current project.\n",
  };
}

export function backupsDir(state: string): string {
  return path.join(state, BACKUPS_DIR_NAME);
}

function lstatOrNull(target: string): fs.Stats | null {
  try {
    return fs.lstatSync(target);
  } catch {
    return null;
  }
}

/** Python `str(error)`-ish renderer for messages mirrored from reset.py. */
function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isMissing(error: unknown): boolean {
  return (error as { code?: string } | null)?.code === "ENOENT";
}

/**
 * Snapshot of the project's learning notes: state dir, the bytes of the three
 * notes that exist, and a fingerprint binding identity + presence + content.
 * Throws (port of `ValueError`/`OSError`) on a NON-REGULAR note — a symlink or
 * directory where a note should be is refused rather than read. Absent notes are
 * simply missing; no state directory → all null.
 */
export function snapshot(cwd: string): {
  state: string | null;
  notes: Record<string, Buffer>;
  fingerprint: string | null;
} {
  const found = discoverStateDir(cwd);
  if (found === null) return { state: null, notes: {}, fingerprint: null };
  const state = found.dir;
  const notes: Record<string, Buffer> = {};
  for (const name of NOTE_NAMES) {
    const file = path.join(state, name);
    let entry: fs.Stats;
    try {
      entry = fs.lstatSync(file);
    } catch (error) {
      if (isMissing(error)) continue; // absent : rien à sauvegarder pour ce fichier
      throw new Error(`Refusing to reset unreadable note: ${file} (${errorMessage(error)})`);
    }
    if (!entry.isFile()) throw new Error("Refusing to reset non-regular note: " + file);
    notes[name] = fs.readFileSync(file);
  }
  // Identity, presence and content: a confirmation cannot drift to another
  // project, nor silently discard notes updated by another session.
  const digest = crypto.createHash("sha256");
  digest.update(Buffer.from(state, "utf8"));
  for (const name of NOTE_NAMES) {
    const data = notes[name];
    const token = JSON.stringify([name, data === undefined ? null : data.toString("hex")]);
    digest.update(Buffer.from(token, "utf8"));
  }
  return { state, notes, fingerprint: digest.digest("hex") };
}

function resolveProject(cwd: string): string {
  const message = "Use an existing absolute project working directory.";
  if (typeof cwd !== "string" || cwd.trim() === "" || !path.isAbsolute(cwd)) throw new Error(message);
  let entry: fs.Stats;
  try {
    entry = fs.statSync(cwd);
  } catch {
    throw new Error(message);
  }
  if (!entry.isDirectory()) throw new Error(message);
  try {
    return fs.realpathSync(cwd);
  } catch {
    throw new Error(message);
  }
}

/** `reset-<ISO>-<rand>` backup name (reset.py: mkdtemp with that prefix). */
function backupName(now: Date): string {
  const iso = now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
  const random = crypto.randomBytes(4).toString("hex");
  return `reset-${iso}-${random}`;
}

/** Atomic-create the backup directory (`mkdtemp` equivalent): 0700, never reusing one. */
function makeBackupDir(parent: string): string {
  for (let attempt = 0; attempt < 100; attempt++) {
    const candidate = path.join(parent, backupName(new Date()));
    try {
      fs.mkdirSync(candidate, { mode: 0o700 });
      return candidate;
    } catch (error) {
      if ((error as { code?: string }).code === "EEXIST") continue;
      throw error;
    }
  }
  throw new Error(`Could not create a fresh backup directory in ${parent}`);
}

/** Write a file and flush it to disk before returning — the backup survives a crash. */
function writeFileSynced(file: string, data: string | Buffer): void {
  fs.writeFileSync(file, data, { mode: 0o600 });
  const fd = fs.openSync(file, "r+");
  try {
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}

/** Flush a directory entry so a crash cannot lose the backup's names. Best effort. */
function fsyncDir(dir: string): void {
  let fd: number | null = null;
  try {
    fd = fs.openSync(dir, "r");
    fs.fsyncSync(fd);
  } catch {
    // Some filesystems refuse to fsync a directory: the files are already flushed.
  } finally {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {
        // closing a directory fd never matters to the caller
      }
    }
  }
}

function failed(error: string, backupDir?: string): ResetResult {
  return backupDir === undefined ? { status: "failed", error } : { status: "failed", backupDir, error };
}

/**
 * Preview, then reset only on an explicit confirmation (port of `reset.py`):
 * no token → preview, NOTHING written; no notes → `no_notes`; token ≠
 * fingerprint → `stale`, NOTHING reset; otherwise complete backup → re-snapshot
 * check → atomic per-file rename. A failed backup leaves the notes intact; a
 * partial replacement returns `{ status: "failed", backupDir }`.
 */
export function reset(cwd: string, confirmation?: string): ResetPreview | ResetResult {
  const project = resolveProject(cwd);
  const snap = snapshot(project);
  const names = Object.keys(snap.notes);

  if (confirmation !== undefined && confirmation !== null) {
    if (names.length === 0 || confirmation !== snap.fingerprint) {
      return {
        status: "stale",
        error: "Target or notes changed. Preview and confirm again; nothing reset.",
      };
    }
  }
  if (names.length === 0) return { status: "no_notes", files: [] };

  const state = snap.state as string;
  const fingerprint = snap.fingerprint as string;
  const backupParent = backupsDir(state);
  const preview: ResetPreview = {
    status: "preview",
    project: path.dirname(state),
    state,
    files: names,
    backupParent,
    fingerprint,
  };
  // `undefined` (and a defensive `null`) means "preview only": a reset NEVER
  // happens without an explicit token, whatever the caller passes.
  if (confirmation === undefined || confirmation === null) return preview;

  // --- Refuse an unusable backup location BEFORE touching the notes ---------
  try {
    const entry = lstatOrNull(backupParent);
    if (entry !== null && (entry.isSymbolicLink() || !entry.isDirectory())) {
      return failed("Backup path must be a real directory; nothing reset.");
    }
    fs.mkdirSync(backupParent, { recursive: true, mode: 0o700 });
  } catch (error) {
    return failed("Backup path is not usable; nothing reset. " + errorMessage(error));
  }

  let backup: string;
  try {
    backup = makeBackupDir(backupParent);
  } catch (error) {
    return failed(`Backup could not be created in ${backupParent}; nothing reset. ${errorMessage(error)}`);
  }

  try {
    // 1. Every original, byte for byte.
    for (const [name, data] of Object.entries(snap.notes)) {
      writeFileSynced(path.join(backup, name), data);
    }
    // 2. Every replacement, fully written and flushed OUTSIDE the active state.
    const templates = freshTemplates();
    for (const [name, text] of Object.entries(templates)) {
      writeFileSynced(path.join(backup, `.new-${name}`), text);
    }
    fsyncDir(backup);

    // 3. Re-snapshot: if another session touched the notes meanwhile, stop.
    if (snapshot(project).fingerprint !== fingerprint) {
      throw new Error("Notes changed during backup; active notes were not reset.");
    }

    // 4. Atomic replacement, one note at a time.
    for (const name of NOTE_NAMES) {
      fs.renameSync(path.join(backup, `.new-${name}`), path.join(state, name));
    }
    fsyncDir(state);
  } catch (error) {
    return failed(
      `Reset did not complete. Backup location: ${backup}. ` +
        `Check active notes before continuing. ${errorMessage(error)}`,
      backup,
    );
  }
  return { status: "done", backupDir: backup };
}
