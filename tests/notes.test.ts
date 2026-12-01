/**
 * Notes writes (`extensions/notes.ts`) — the mechanical edits of progress.md
 * (build log) and profile.md (`Learning mode:` line), extracted from
 * index.ts (audit releases M3/M4, audit externe F3).
 *
 * What is covered:
 *  - `appendBuildLog`: the line merges under `## Build log`, the sections
 *    after it survive on disk, no temp file is left behind, a symlinked
 *    state file is refused (M3), a giant file is skipped not read (M4), and
 *    invalid UTF-8 is refused without touching a byte;
 *  - `setLearningModeLine`: EVERY `Learning mode:` line is replaced (a
 *    profile with two paused lines resumes to none), an absent line is
 *    inserted near the top, and the same symlink/size/UTF-8 guards hold.
 *
 * Every test works in `fs.mkdtempSync(...)`. Run: `bun test` / `node --test`.
 */

import { test } from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { appendBuildLog, setLearningModeLine } from "../extensions/notes.ts";
import { profileIsActive } from "../extensions/state.ts";

/** Fresh temp directory, removed after the test. */
function tempDir(t: TestContext): string {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "compagnon-notes-")));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** Directory entries other than `keep` — a temp leftover leaks here. */
function strayFiles(dir: string, keep: string[]): string[] {
  return fs.readdirSync(dir).filter((f) => !keep.includes(f));
}

// ---------------------------------------------------------------------------
// setLearningModeLine
// ---------------------------------------------------------------------------

test("profile: resume replaces EVERY paused line — none left, profile active", (t) => {
  const dir = tempDir(t);
  const profile = path.join(dir, "profile.md");
  fs.writeFileSync(
    profile,
    "# Profile\n\nLearning mode: paused\n\nSome prose I care about.\n\n" +
      "Learning mode: paused (again, from an older bug)\n",
  );
  assert.equal(profileIsActive(profile), false, "paused → inactive before the fix");

  assert.equal(setLearningModeLine(profile, "active"), true);

  const text = fs.readFileSync(profile, "utf8");
  const modeLines = text.match(/^Learning mode:.*$/gim) ?? [];
  assert.equal(modeLines.length, 2, "the two lines are rewritten in place, not collapsed");
  assert.ok(modeLines.every((l) => l === "Learning mode: active"), "no paused mode line survives");
  assert.ok(!/paused/i.test(text), "the word paused is gone from every mode line");
  assert.ok(text.includes("Some prose I care about."), "the prose between survives");
  assert.equal(profileIsActive(profile), true, "resume → active");
  assert.deepEqual(strayFiles(dir, ["profile.md"]), [], "atomic write: no temp file left behind");
});

test("profile: the mode line is inserted near the top when absent", (t) => {
  const dir = tempDir(t);
  const profile = path.join(dir, "profile.md");
  fs.writeFileSync(profile, "# Profile\n\nDomain: software development\n");

  assert.equal(setLearningModeLine(profile, "paused"), true);

  const lines = fs.readFileSync(profile, "utf8").split("\n");
  const at = lines.findIndex((l) => l === "Learning mode: paused");
  assert.ok(at > 0 && at <= 3, "inserted near the top");
  assert.ok(lines.includes("Domain: software development"), "the content is kept");
  assert.equal(profileIsActive(profile), false, "paused → inactive");
});

test("profile: invalid UTF-8 is refused — not a byte changes", (t) => {
  const dir = tempDir(t);
  const profile = path.join(dir, "profile.md");
  // 0xe9 alone (latin-1 é) and 0xff 0xfe: invalid UTF-8 sequences.
  const bytes = Buffer.concat([
    Buffer.from("Learning mode: paused\nCaf\xe9 fix\xe9 en latin-1 : "),
    Buffer.from([0xff, 0xfe]),
    Buffer.from("\n"),
  ]);
  fs.writeFileSync(profile, bytes);

  assert.equal(setLearningModeLine(profile, "active"), false, "refused, never repaired");
  assert.deepEqual(fs.readFileSync(profile), bytes, "the bytes are untouched");
  assert.equal(profileIsActive(profile), false, "state.ts's fatal decoder agrees: not active");
});

test("profile: a symlinked profile is refused (M3)", (t) => {
  const dir = tempDir(t);
  const outside = fs.mkdtempSync(path.join(dir, "outside-"));
  const real = path.join(outside, "profile.md");
  fs.writeFileSync(real, "Learning mode: paused\n");
  const link = path.join(dir, "profile.md");
  fs.symlinkSync(real, link);

  assert.equal(setLearningModeLine(link, "active"), false, "no write-through a symlink");
  assert.equal(fs.readFileSync(real, "utf8"), "Learning mode: paused\n", "the target is untouched");
});

test("profile: a giant profile is skipped, not read (M4)", (t) => {
  const dir = tempDir(t);
  const profile = path.join(dir, "profile.md");
  const before = `Learning mode: paused\n${"# big\n".repeat(300_000)}`; // > 1 MiB
  fs.writeFileSync(profile, before);

  assert.equal(setLearningModeLine(profile, "active"), false);
  assert.equal(fs.readFileSync(profile, "utf8"), before, "unchanged");
});

// ---------------------------------------------------------------------------
// appendBuildLog
// ---------------------------------------------------------------------------

test("progress: the append merges the section, later sections survive on disk", (t) => {
  const dir = tempDir(t);
  const progress = path.join(dir, "progress.md");
  fs.writeFileSync(
    progress,
    "# Progress\n\n## Build log\n\n- 2026-01-01 built a\n\n" +
      "## Pending decision\n\nWhich DB?\n- Postgres\n- SQLite\n\n" +
      "## Notes\n\nProse I care about.\n",
  );

  appendBuildLog(progress, "2026-01-02 · build · 1 file(s): src/a.ts");

  const text = fs.readFileSync(progress, "utf8");
  assert.ok(
    text.includes("## Build log\n\n- 2026-01-01 built a\n- 2026-01-02 · build · 1 file(s): src/a.ts"),
    "the new entry lands inside the section",
  );
  assert.ok(text.includes("## Pending decision\n\nWhich DB?\n- Postgres\n- SQLite"), "the decision section survives");
  assert.ok(text.includes("## Notes\n\nProse I care about."), "the notes section survives");
  assert.deepEqual(strayFiles(dir, ["progress.md"]), [], "atomic write: no temp file left behind");
});

test("progress: the section is created when absent", (t) => {
  const dir = tempDir(t);
  const progress = path.join(dir, "progress.md");
  fs.writeFileSync(progress, "# Progress\n\nOnly prose for now.\n");

  appendBuildLog(progress, "2026-01-02 built b");

  const text = fs.readFileSync(progress, "utf8");
  assert.ok(text.startsWith("# Progress\n\nOnly prose for now."), "the existing prose stays first");
  assert.ok(text.includes("## Build log\n\n- 2026-01-02 built b"), "the section is appended");
});

test("progress: invalid UTF-8 is refused — not a byte changes", (t) => {
  const dir = tempDir(t);
  const progress = path.join(dir, "progress.md");
  // 0xc3 followed by '(' is not a valid UTF-8 sequence.
  const bytes = Buffer.concat([Buffer.from("## Build log\n\n- ancienne entr\xe9e "), Buffer.from([0xc3, 0x28])]);
  fs.writeFileSync(progress, bytes);

  appendBuildLog(progress, "2026-01-02 built b");

  assert.deepEqual(fs.readFileSync(progress), bytes, "refused, never repaired into U+FFFD");
  assert.deepEqual(strayFiles(dir, ["progress.md"]), [], "nothing was written at all");
});

test("progress: a symlinked progress.md is refused (M3)", (t) => {
  const dir = tempDir(t);
  const outside = fs.mkdtempSync(path.join(dir, "outside-"));
  const real = path.join(outside, "progress.md");
  fs.writeFileSync(real, "## Build log\n\n- a\n");
  const link = path.join(dir, "progress.md");
  fs.symlinkSync(real, link);

  appendBuildLog(link, "2026-01-02 built b");

  assert.equal(fs.readFileSync(real, "utf8"), "## Build log\n\n- a\n", "no write-through a symlink");
});

test("progress: a giant progress.md is skipped, not read (M4)", (t) => {
  const dir = tempDir(t);
  const progress = path.join(dir, "progress.md");
  const before = `## Build log\n\n${"- entry\n".repeat(600_000)}`; // > 2 MiB
  fs.writeFileSync(progress, before);

  appendBuildLog(progress, "2026-01-02 built b");

  assert.equal(fs.readFileSync(progress, "utf8"), before, "unchanged");
});
