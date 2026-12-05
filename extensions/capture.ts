/**
 * turn_end capture of what a turn mechanically did — counters/timestamps only,
 * no LLM, no judgment. Paths come from the tool RESULT, never the assistant text
 * (only summary/bare-path/diff-header lines count; no path → still recorded with
 * ""). Duplicates (same tool+path) collapse; no write when nothing changed; never
 * throws. Pure: `node:*` + `./deck.ts`. Contract: doc/09 §capture.ts, doc/10 §Phase 4,
 * doc/06. Constraints (doc/09): no pi/TypeBox import, no side effect at import.
 */

import { loadDeck, saveDeck, withDeckLock, logActivity, dayKey } from "./deck.ts";
import type { ActivityEntry, DeckData, Lesson, Quiz } from "./deck.ts";

// 1. Mutations collected from a turn's tool results

/** Tools whose success changes a file (doc/10 §Phase 4 "mutations"). */
const MUTATION_TOOLS: ReadonlySet<string> = new Set([
  "write",
  "edit",
  "replace",
  "replace_match",
  "insert",
  "copy",
  "move",
]);

export const MUTATION_ACTIVITY_KIND = "mutation";

export interface TurnMutation {
  tool: string;
  path: string;
  ok: boolean;
}

/** Result text of the current line must carry one of these to bind a bare filename. */
const SUMMARY_WORDS = /\b(?:wrote|written|write|saved|updated|replaced|inserted|copied|moved|edited|patched|modified|created|removed|deleted|file|path)\b/i;

const DIFF_HEADER = /^(?:\+\+\+|---)\s+[ab]\/(.+?)(?:\t.*)?$/;

/** Diff/body/code lines: never the mutation summary, so never a path source. */
const CODE_LINE = /^(?:const|let|var|function|class|import|export|return|if|for|while|switch|case|type|interface|def|from|package|#include|@|\/\/|\/\*|\*|@@|\+(?![+])|-(?!-))/;

/** Prose abbreviations that look like `name.ext` but are not files. */
const PROSE_ABBREVIATIONS: ReadonlySet<string> = new Set(["e.g", "i.e"]);

const PATH_TOKEN = /(?:~\/|\.{1,2}\/|\/)?(?:[A-Za-z0-9_.@+-]+\/)*[A-Za-z0-9_.@+-]+\.[A-Za-z][A-Za-z0-9_+-]*/g;

/** Strip the punctuation a sentence puts after a path, never a real name. */
function cleanToken(token: string): string {
  return token.replace(/[.,;:)\]}'"`]+$/, "");
}

function pathFromLine(line: string): string | null {
  const diff = DIFF_HEADER.exec(line);
  if (diff) {
    const fromDiff = cleanToken(diff[1]);
    return fromDiff === "" ? null : fromDiff;
  }
  if (CODE_LINE.test(line) || line.includes("=>")) return null;

  let weak: string | null = null;
  for (const match of line.matchAll(PATH_TOKEN)) {
    const raw = match[0];
    const start = match.index ?? 0;
    const before = line.slice(0, start);
    const after = line.slice(start + raw.length);
    const token = cleanToken(raw);
    if (token === "" || token.startsWith("//") || before.endsWith("://")) continue;
    // A token with a separator is a path: it wins on the first line that has one.
    if (token.includes("/")) return token;
    // A bare `file.ts` is only a filename when it is not a dotted identifier
    // (`event.turnIndex(...)`) and the line reads like a mutation summary.
    if (
      weak === null &&
      !PROSE_ABBREVIATIONS.has(token.toLowerCase()) &&
      !after.startsWith("(") &&
      !after.startsWith("[")
    ) {
      weak = token;
    }
  }
  return weak !== null && SUMMARY_WORDS.test(line) ? weak : null;
}

function extractPath(text: string): string {
  if (typeof text !== "string" || text === "") return "";
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line === "") continue;
    const found = pathFromLine(line);
    if (found !== null) return found;
  }
  return "";
}

/**
 * Successful mutations of a turn, in tool-result order: only MUTATION_TOOLS
 * count and an errored result never does; exact duplicates (same tool, same
 * path — a retried result) are collapsed.
 */
export function collectMutations(
  toolResults: { toolName: string; isError?: boolean; text: string }[],
): TurnMutation[] {
  const out: TurnMutation[] = [];
  if (!Array.isArray(toolResults)) return out;
  const seen = new Set<string>();
  for (const result of toolResults) {
    if (!result || result.isError === true) continue;
    const tool = typeof result.toolName === "string" ? result.toolName.trim().toLowerCase() : "";
    if (!MUTATION_TOOLS.has(tool)) continue;
    // A tool result can carry a giant single-line payload: the mutation path lives
    // at the start of the result, so cap the input BEFORE any O(n²) scan — a turn never blocks on capture.
    const raw = typeof result.text === "string" ? result.text.slice(0, 8192) : "";
    const file = extractPath(raw);
    const key = `${tool}\u0000${file}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ tool, path: file, ok: true });
  }
  return out;
}

// 2. Turn flush into the global deck

export interface CaptureInput {
  mutations: TurnMutation[];
  presentedQuizIds: string[];
  validated: boolean;
  /** Clock override for tests; defaults to `Date.now()`. */
  now?: number;
}

/** What the flush recorded (all-empty on a failed/quiet flush). */
export interface CaptureResult {
  recorded: number;
  quizSeen: string[];
  lessonTouched: string | null;
}

/** Newest lesson still in progress (done lessons are not live for an approval). */
function newestLiveLesson(db: DeckData): Lesson | null {
  let best: Lesson | null = null;
  for (const lesson of db.lessons) {
    if (lesson.status !== "live") continue;
    if (!best) {
      best = lesson;
      continue;
    }
    const at = lesson.updatedAt || lesson.createdAt;
    const bestAt = best.updatedAt || best.createdAt;
    if (at >= bestAt) best = lesson;
  }
  return best;
}

type SeenQuiz = Quiz & { seen?: boolean };
type ApprovedLesson = Lesson & { stepApprovedAt?: number };

/**
 * Flush one turn into `deck.json`: every mutation becomes an `activity` entry
 * (kind "mutation"), every presented quiz is marked `seen: true` (it stays OPEN:
 * attempts untouched), an approved checkpoint stamps `stepApprovedAt` on the
 * newest live lesson. No write when nothing changed; atomic save; never throws —
 * a failed flush returns the zeroed result.
 */
export function flushCapture(deckDir: string, input: CaptureInput): CaptureResult {
  const empty: CaptureResult = { recorded: 0, quizSeen: [], lessonTouched: null };
  try {
    const now = input.now ?? Date.now();
    const mutations = Array.isArray(input.mutations) ? input.mutations : [];
    const presented = Array.isArray(input.presentedQuizIds)
      ? input.presentedQuizIds.filter((id) => typeof id === "string" && id !== "")
      : [];
    // Read-modify-write on the GLOBAL deck → advisory lock.
    return withDeckLock(deckDir, (): CaptureResult => {
    const db = loadDeck(deckDir);
    let changed = false;

    for (let i = 0; i < mutations.length; i += 1) {
      logActivity(db, MUTATION_ACTIVITY_KIND, now);
      changed = true;
    }

    const quizSeen: string[] = [];
    if (presented.length > 0) {
      const wanted = new Set(presented);
      for (const quiz of db.quizzes) {
        if (!wanted.has(quiz.id)) continue;
        const record = quiz as SeenQuiz;
        if (record.seen !== true) {
          record.seen = true;
          changed = true;
        }
        if (!quizSeen.includes(quiz.id)) quizSeen.push(quiz.id);
      }
    }

    let lessonTouched: string | null = null;
    if (input.validated === true) {
      const lesson = newestLiveLesson(db);
      if (lesson) {
        (lesson as ApprovedLesson).stepApprovedAt = now;
        lessonTouched = lesson.id;
        changed = true;
      }
    }

    if (changed) saveDeck(db, deckDir);
    return { recorded: mutations.length, quizSeen, lessonTouched };
    });
  } catch {
    return empty;
  }
}

// 3. Optional mechanical progress.md line

/**
 * One dated line for `.compagnon/progress.md` (max 3 distinct paths, count =
 * mutations), or `null` when the turn touched no file. Mechanical on purpose
 * (doc/03: the model owns the file) — writing the line is the glue's decision,
 * a pure function cannot append.
 */
export function captureNote(mutations: TurnMutation[], now: number = Date.now()): string | null {
  if (!Array.isArray(mutations) || mutations.length === 0) return null;
  const paths: string[] = [];
  for (const mutation of mutations) {
    const value = mutation && typeof mutation.path === "string" ? mutation.path.trim() : "";
    if (value !== "" && !paths.includes(value)) paths.push(value);
  }
  const shown = paths.slice(0, 3);
  const detail = shown.length > 0 ? `: ${shown.join(", ")}` : "";
  return `${dayKey(now)} · build · ${mutations.length} file(s)${detail}`;
}

// Build log

/**
 * Merge `line` into the `## Build log` section (newest `max` entries kept). The
 * heading must be an EXACT line — a similar learner heading ("## Build logs",
 * "## Build log archive") is never renamed or cleared, and without the exact
 * heading the section is appended at the end. The section ends at the next
 * heading; later sections are re-attached intact. Pure: no fs, directly testable.
 */
export function mergeBuildLog(text: string, line: string, max: number): string {
	const section = "## Build log";
	const entry = `- ${line}`;
	const limit = Number.isFinite(max) ? Math.max(1, Math.floor(max)) : 1;
	const lines = text.split("\n");
	let at = -1;
	for (let i = lines.length - 1; i >= 0; i -= 1) {
		if (lines[i].trim() === section) {
			at = i;
			break;
		}
	}
	if (at >= 0) {
		let end = lines.length;
		for (let i = at + 1; i < lines.length; i += 1) {
			if (/^#{1,6}\s/.test(lines[i])) {
				end = i;
				break;
			}
		}
		const before = lines.slice(0, at);
		const oldBullets = lines.slice(at + 1, end).filter((l) => l.startsWith("- "));
		const kept = [...oldBullets, entry].slice(-limit);
		const head = `${before.join("\n").replace(/\s+$/, "")}\n\n${section}\n\n${kept.join("\n")}`;
		const tail = lines.slice(end).join("\n").replace(/\s+$/, "");
		return tail === "" ? `${head}\n` : `${head}\n\n${tail}\n`;
	}
	return `${text.replace(/\s*$/, "")}\n\n${section}\n\n${entry}\n`;
}
