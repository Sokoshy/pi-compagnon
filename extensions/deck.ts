/**
 * Global SM-2 deck + derived concept levels — pure module. Owns `~/.compagnon/pi/deck.json`
 * (ONE deck for every project, doc/03): lessons, cards, quizzes, activity; grading only via
 * `answerQuiz`; SM-2 = `schedule()` (lwc-exact: again → 10 min & ease −0.2 floor 1.3, hard ×1.2,
 * good ×ease, easy ×ease×1.3 & ease +0.15); tags labeled from the deck alone (`deriveConcepts`).
 * Contract: doc/06-DASHBOARD-ET-SM2.md EN ENTIER. Constraints (doc/09): pure — `node:*` +
 * `./config.ts` only, no pi import, no import-time side effect, erasable-only TS.
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import { compagnonDir } from "./config.ts";

// ===========================================================================
// 1. Deck shape (doc/06 §Deck, the JSON written to ~/.compagnon/pi/deck.json)
// ===========================================================================

export const DECK_FILE_NAME = "deck.json";
export const CONCEPTS_FILE_NAME = "concepts.json";
export const DECK_VERSION = 1;
export const MISSED_TAG = "missed";
/** Quiz kinds (doc/06: predict before the code, check on a concept, diff on a real diff). */
export const QUIZ_KINDS = ["predict", "check", "diff"] as const;
export type QuizKind = (typeof QUIZ_KINDS)[number];
/** SM-2 grades, dashboard keys 1-4, in lwc's order. */
export type Grade = "again" | "hard" | "good" | "easy";
export type QuizSource = "agent" | "dashboard";

const GRADES: Record<Grade, number> = { again: 0, hard: 1, good: 2, easy: 3 };
/** Cap du journal d'activité (lwc). */
export const ACTIVITY_CAP = 5000;

const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const LAPSE_DELAY_MS = 10 * MINUTE_MS;
const LIVE_WINDOW_MS = 2 * 60 * MINUTE_MS;

const DEFAULT_EASE = 2.5;
const MIN_EASE = 1.3;
/** Maturity threshold, days (doc/06: "maturité ≥ 21 jours"). */
export const MATURE_INTERVAL_DAYS = 21;
/** Below this interval a card is still consolidating ("zone learning"), days. */
export const LEARNING_INTERVAL_DAYS = 3;
/** `shaky` when the honest first-answer rate is below this (doc/06). */
export const SHAKY_ACCURACY = 0.6;
/** `solid` needs at least this first-answer rate (doc/06). */
export const SOLID_ACCURACY = 0.8;

export interface Card {
  id: string;
  lessonId: string;
  front: string;
  back: string;
  tags: string[];
  /** SM-2 ease factor, never below 1.3. */
  ease: number;
  /** Current interval in days (0 = relearning). */
  interval: number;
  reviews: number;
  lapses: number;
  createdAt: number;
  due: number;
  lastReviewed: number | null;
  fromQuiz?: string;
  /** First answer to the linked quiz (miss-cards); `null` for ordinary cards. */
  firstTry: boolean | null;
}

export interface QuizAttempt {
  at: number;
  chosen: number;
  correct: boolean;
  source: string;
  reported: boolean;
}

export interface Quiz {
  id: string;
  lessonId: string;
  kind: QuizKind;
  question: string;
  options: string[];
  /** Index into `options`; never serialized by a live view before answering. */
  answerIndex: number;
  explanation: string;
  tags: string[];
  createdAt: number;
  attempts: QuizAttempt[];
  seen?: boolean;
}

export interface LessonChange {
  file?: string;
  what: string;
  why: string;
}

export interface LessonNote {
  id: string;
  title: string;
  body: string;
  createdAt: number;
}

export interface Lesson {
  id: string;
  title: string;
  goal: string;
  critique: string;
  tags: string[];
  project: string;
  status: "live" | "done";
  createdAt: number;
  completedAt: number | null;
  updatedAt: number;
  summary: string;
  changes: LessonChange[];
  /** Concepts named during the lesson (Design checkpoint coverage rule). */
  concepts: string[];
  notes: LessonNote[];
  stepApprovedAt?: number;
}

export interface ActivityEntry {
  at: number;
  day: string;
  kind: string;
}

export interface DeckData {
  version: number;
  lessons: Lesson[];
  cards: Card[];
  quizzes: Quiz[];
  activity: ActivityEntry[];
}

export interface LessonScore {
  answered: number;
  correctFirstTry: number;
  total: number;
}

export interface LiveQuiz {
  id: string;
  kind: QuizKind;
  question: string;
  options: string[];
  createdAt: number;
  answered: {
    chosen: number;
    correct: boolean;
    correctIndex: number;
    explanation: string;
  } | null;
}

export interface LiveLesson extends Lesson {
  quizzes: LiveQuiz[];
  cards: number;
  score: LessonScore;
}

export interface DayInsight {
  day: string;
  correct: number;
  missed: number;
  reviews: number;
}

export interface TopicInsight {
  tag: string;
  answered: number;
  firstTry: number;
  now: number;
  cards: number;
  lapses: number;
  accuracy: number;
}

export interface MemoryBuckets {
  new: number;
  learning: number;
  young: number;
  mature: number;
}

export interface Insights {
  days: DayInsight[];
  topics: TopicInsight[];
  memory: MemoryBuckets;
  fixed: number;
  projects: number;
  concepts: number;
  answered14: number;
}

export interface ProgressSummary {
  lessons: number;
  cards: number;
  cards_due: number;
  cards_mature: number;
  quizzes_answered: number;
  first_try_accuracy: number | null;
  streak_days: number;
  weakest_topics: string[];
  insights: Insights;
  recent_lessons: { id: string; title: string; project: string; score: LessonScore }[];
  /**
   * Inherited from lwc's doc/06 key but never set here — `mode` belongs to config.ts;
   * the caller merges `loadConfig().mode` into the dashboard value.
   */
  mode?: string;
}

export type ConceptLevel = "exposed" | "shaky" | "solid";

export interface ConceptState {
  level: ConceptLevel;
  /** Days since the tag's first activity (card/quiz creation). */
  since: number;
  /** First-answer success rate (0-1, 2 decimals); `null` when nothing answered. */
  firstTry: number | null;
  cards: number;
  lapses: number;
}

// ===========================================================================
// 2. Paths, tolerant load, atomic save
// ===========================================================================

export function deckFilePath(dir: string = compagnonDir()): string {
  return path.join(dir, DECK_FILE_NAME);
}

export function conceptsFilePath(dir: string = compagnonDir()): string {
  return path.join(dir, CONCEPTS_FILE_NAME);
}

function isEmptyObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isPresent<T>(value: T | null): value is T {
  return value !== null;
}

function finite(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function count(value: unknown): number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : 0;
}

function str(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function strList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

function records(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.filter(isEmptyObject) : [];
}

function emptyDeck(): DeckData {
  return { version: DECK_VERSION, lessons: [], cards: [], quizzes: [], activity: [] };
}

/**
 * Unparsable deck → moved aside (`deck.json.bak`, then `.bak.2`, `.bak.3`…): a second
 * corruption never erases the first snapshot. Best effort: on failure the file stays.
 */
function quarantineDeck(file: string): void {
  try {
    if (!fs.statSync(file).isFile()) return; // never move a directory or a link out of the way
  } catch {
    return;
  }
  try {
    let target = `${file}.bak`;
    for (let n = 2; fs.existsSync(target); n += 1) target = `${file}.bak.${n}`;
    fs.renameSync(file, target);
  } catch {
  }
}

function normalizeCard(raw: unknown): Card | null {
  if (!isEmptyObject(raw) || typeof raw.id !== "string" || !isSafeId(raw.id)) return null;
  const createdAt = finite(raw.createdAt) ?? 0;
  const card: Card = {
    id: raw.id,
    lessonId: str(raw.lessonId),
    front: str(raw.front),
    back: str(raw.back),
    tags: strList(raw.tags),
    ease: Math.max(MIN_EASE, finite(raw.ease) ?? DEFAULT_EASE),
    interval: Math.max(0, finite(raw.interval) ?? 0),
    reviews: count(raw.reviews),
    lapses: count(raw.lapses),
    createdAt,
    due: finite(raw.due) ?? createdAt,
    lastReviewed: finite(raw.lastReviewed),
    firstTry: typeof raw.firstTry === "boolean" ? raw.firstTry : null,
  };
  if (typeof raw.fromQuiz === "string" && raw.fromQuiz !== "") card.fromQuiz = raw.fromQuiz;
  return card;
}

function normalizeAttempt(raw: Record<string, unknown>): QuizAttempt {
  return {
    at: finite(raw.at) ?? 0,
    chosen: count(raw.chosen),
    correct: raw.correct === true,
    source: str(raw.source, "agent"),
    // An attempt with no flag predates this format: do not re-report it.
    reported: typeof raw.reported === "boolean" ? raw.reported : true,
  };
}

/** One quiz, repaired with defaults. An out-of-range answerIndex drops the whole quiz:
 * clamping to 0 would silently teach that option 0 is correct — a hostile deck must not trick. */
function normalizeQuiz(raw: unknown): Quiz | null {
  if (!isEmptyObject(raw) || typeof raw.id !== "string" || !isSafeId(raw.id)) return null;
  const options = strList(raw.options);
  const answerIndex = count(raw.answerIndex);
  if (answerIndex >= options.length) return null;
  const kind = (QUIZ_KINDS as readonly string[]).includes(str(raw.kind)) ? (raw.kind as QuizKind) : "check";
  return {
    id: raw.id,
    lessonId: str(raw.lessonId),
    kind,
    question: str(raw.question),
    options,
    answerIndex,
    explanation: str(raw.explanation),
    tags: strList(raw.tags),
    createdAt: finite(raw.createdAt) ?? 0,
    attempts: records(raw.attempts).map(normalizeAttempt),
    ...(raw.seen === true ? { seen: true } : {}),
  };
}

function normalizeChange(raw: Record<string, unknown>): LessonChange {
  const change: LessonChange = { what: str(raw.what), why: str(raw.why) };
  if (typeof raw.file === "string" && raw.file !== "") change.file = raw.file;
  return change;
}

function normalizeNote(raw: Record<string, unknown>): LessonNote {
  return { id: str(raw.id), title: str(raw.title), body: str(raw.body), createdAt: finite(raw.createdAt) ?? 0 };
}

function normalizeLesson(raw: unknown): Lesson | null {
  if (!isEmptyObject(raw) || typeof raw.id !== "string" || !isSafeId(raw.id)) return null;
  const createdAt = finite(raw.createdAt) ?? 0;
  const completedAt = finite(raw.completedAt);
  return {
    id: raw.id,
    title: str(raw.title),
    goal: str(raw.goal),
    critique: str(raw.critique),
    tags: strList(raw.tags),
    project: str(raw.project),
    status: raw.status === "done" ? "done" : "live",
    createdAt,
    completedAt,
    updatedAt: finite(raw.updatedAt) ?? completedAt ?? createdAt,
    summary: str(raw.summary),
    changes: records(raw.changes).map(normalizeChange),
    concepts: strList(raw.concepts),
    notes: records(raw.notes).map(normalizeNote),
    ...(finite(raw.stepApprovedAt) != null ? { stepApprovedAt: finite(raw.stepApprovedAt) as number } : {}),
  };
}

function normalizeActivity(raw: unknown): ActivityEntry | null {
  if (!isEmptyObject(raw)) return null;
  const at = finite(raw.at);
  const day = str(raw.day);
  const kind = str(raw.kind);
  if (at === null || day === "" || kind === "") return null;
  return { at, day, kind };
}

function normalizeDeck(raw: Record<string, unknown>): DeckData {
  return {
    version: count(raw.version) > 0 ? count(raw.version) : DECK_VERSION,
    lessons: records(raw.lessons).map(normalizeLesson).filter(isPresent),
    cards: records(raw.cards).map(normalizeCard).filter(isPresent),
    quizzes: records(raw.quizzes).map(normalizeQuiz).filter(isPresent),
    activity: records(raw.activity).map(normalizeActivity).filter(isPresent),
  };
}

/** Deck from disk, tolerant by contract (doc/06): missing/unreadable or unparsable → empty
 * deck (unparsable is quarantined as `.bak`); parsable-but-partial → repaired field by field. Never throws. */
export function loadDeck(dir: string = compagnonDir()): DeckData {
  const file = deckFilePath(dir);
  let text: string;
  try {
    // A hostile multi-hundred-MB deck must not stall the event loop in a synchronous
    // parse — treated like a corrupt file (quarantined, empty deck).
    if (fs.statSync(file).size > 8 * 1024 * 1024) {
      quarantineDeck(file);
      return emptyDeck();
    }
    text = fs.readFileSync(file, "utf8");
  } catch {
    // Absent (first run) or unreadable (permissions): empty deck, nothing moved — unreadable ≠ corrupt.
    return emptyDeck();
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    quarantineDeck(file);
    return emptyDeck();
  }
  if (!isEmptyObject(parsed)) {
    quarantineDeck(file);
    return emptyDeck();
  }
  return normalizeDeck(parsed);
}

/** Atomic write, in this order: sibling temp file fully written + fsynced → renamed over
 * the target → temp removed on failure. Throws on failure (the caller decides what a write error means). */
function writeAtomic(file: string, data: string): void {
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(dir, `.${path.basename(file)}.${process.pid}.${crypto.randomBytes(4).toString("hex")}.tmp`);
  let tempExists = false;
  try {
    const fd = fs.openSync(tmp, "w", 0o600);
    tempExists = true;
    try {
      fs.writeFileSync(fd, data, "utf8");
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(tmp, file);
    tempExists = false;
  } finally {
    if (tempExists) {
      try {
        fs.rmSync(tmp, { force: true });
      } catch {
      }
    }
  }
}

export function saveDeck(db: DeckData, dir: string = compagnonDir()): void {
  writeAtomic(deckFilePath(dir), `${JSON.stringify(db, null, 2)}\n`);
}

/**
 * Advisory inter-process lock on the GLOBAL deck: without it, parallel load-modify-save
 * is last-writer-wins and a graded answer disappears. `mkdir` is atomic (EEXIST = held),
 * bounded wait (LOCK_TIMEOUT_MS), stale lock (LOCK_STALE_MS, crashed process) recovered;
 * on timeout we proceed WITHOUT the lock — learning never blocks a session (doc/09).
 */
const LOCK_STALE_MS = 5_000;
const LOCK_TIMEOUT_MS = 500;

function sleepSync(ms: number): void {
	Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

export function withDeckLock<T>(dir: string, fn: () => T): T {
	const lockDir = `${deckFilePath(dir)}.lock`;
	fs.mkdirSync(path.dirname(lockDir), { recursive: true });
	const start = Date.now();
	for (;;) {
		try {
			fs.mkdirSync(lockDir); // atomique : seul un process le crée
			try {
				return fn();
			} finally {
				try {
					fs.rmSync(lockDir, { recursive: true, force: true });
				} catch {
				}
			}
		} catch (e) {
			if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
		}
		try {
			const st = fs.statSync(lockDir);
			if (Date.now() - st.mtimeMs > LOCK_STALE_MS) {
				fs.rmSync(lockDir, { recursive: true, force: true }); // process crashé → récupéré
				continue;
			}
		} catch {
			continue; // vient d'être libéré → retenter
		}
		if (Date.now() - start > LOCK_TIMEOUT_MS) return fn(); // advisory : jamais bloquer
		sleepSync(5);
	}
}

/** Read-modify-write helper: `fn` throws before anything is written, like lwc. */
function mutate<T>(dir: string, fn: (db: DeckData) => T): T {
	return withDeckLock(dir, () => {
		const db = loadDeck(dir);
		const result = fn(db);
		saveDeck(db, dir);
		return result;
	});
}

// ===========================================================================
// 3. Small helpers (ids, activity, grades)
// ===========================================================================

/** Ids reach HTML attributes — restrict them to a plain charset (injection). */
function isSafeId(id: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(id);
}

function newId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(4).toString("hex")}`;
}

/** UTC day key — streaks and charts stay timezone-stable (lwc). */
export function dayKey(now: number): string {
  return new Date(now).toISOString().slice(0, 10);
}

export function logActivity(db: DeckData, kind: string, now: number): void {
  db.activity.push({ at: now, day: dayKey(now), kind });
  if (db.activity.length > ACTIVITY_CAP) db.activity = db.activity.slice(-ACTIVITY_CAP);
}

export function lessonScore(db: DeckData, lessonId: string): LessonScore {
  const quizzes = db.quizzes.filter((q) => q.lessonId === lessonId);
  const answered = quizzes.filter((q) => q.attempts.length > 0);
  return {
    answered: answered.length,
    correctFirstTry: answered.filter((q) => q.attempts[0].correct).length,
    total: quizzes.length,
  };
}

// ===========================================================================
// 4. Lessons (lwc createLesson / addItems / completeLesson)
// ===========================================================================

export interface CreateLessonInput {
  title: string;
  goal?: string;
  critique?: string;
  project?: string;
  tags?: string[];
}

/** Create a live lesson; `project` defaults to `basename(cwd)` (doc/06). */
export function createLesson(dir: string, input: CreateLessonInput, cwd: string): Lesson {
  if (!input.title) throw new Error('"title" is required.');
  const now = Date.now();
  return mutate(dir, (db) => {
    const lesson: Lesson = {
      id: newId("lesson"),
      title: input.title,
      goal: input.goal ?? "",
      critique: input.critique ?? "",
      tags: [...(input.tags ?? [])],
      project: input.project || path.basename(cwd),
      status: "live",
      createdAt: now,
      completedAt: null,
      updatedAt: now,
      summary: "",
      changes: [],
      concepts: [],
      notes: [],
    };
    db.lessons.push(lesson);
    logActivity(db, "lesson", now);
    return lesson;
  });
}

export interface FlashcardInput {
  front: string;
  back: string;
  tags?: string[];
}

export interface QuizInput {
  question: string;
  options: string[];
  answer_index: number;
  explanation?: string;
  tags?: string[];
  kind?: QuizKind;
}

export interface NoteInput {
  title: string;
  body: string;
}

export interface AddItemsInput {
  lesson_id: string;
  flashcards?: FlashcardInput[];
  quiz?: QuizInput[];
  notes?: NoteInput[];
  changes?: LessonChange[];
  summary?: string;
}

export interface AddItemsResult {
  cards: Card[];
  quizzes: Quiz[];
}

function makeCard(lessonId: string, input: FlashcardInput, now: number, dueIn: number = DAY_MS): Card {
  if (!input.front || !input.back) throw new Error('Each flashcard needs "front" and "back".');
  return {
    id: newId("card"),
    lessonId,
    front: input.front,
    back: input.back,
    tags: [...(input.tags ?? [])],
    ease: DEFAULT_EASE,
    interval: 0,
    reviews: 0,
    lapses: 0,
    createdAt: now,
    due: now + dueIn,
    lastReviewed: null,
    firstTry: null,
  };
}

/** Build one quiz; validation messages are lwc's (the model reads them). */
function makeQuiz(lessonId: string, input: QuizInput, now: number): Quiz {
  if (!input.question || !Array.isArray(input.options) || input.options.length < 2) {
    throw new Error('Each quiz item needs "question" and at least 2 "options".');
  }
  if (!Number.isInteger(input.answer_index) || input.answer_index < 0 || input.answer_index >= input.options.length) {
    throw new Error(`answer_index must be an integer between 0 and ${input.options.length - 1}.`);
  }
  const kind = input.kind ?? "check";
  if (!(QUIZ_KINDS as readonly string[]).includes(kind)) {
    throw new Error(`kind must be one of: ${QUIZ_KINDS.join(", ")}`);
  }
  return {
    id: newId("quiz"),
    lessonId,
    kind,
    question: input.question,
    options: [...input.options],
    answerIndex: input.answer_index,
    explanation: input.explanation ?? "",
    tags: [...(input.tags ?? [])],
    createdAt: now,
    attempts: [],
  };
}

function makeNote(input: NoteInput, now: number): LessonNote {
  if (!input.title || !input.body) throw new Error('Each note needs "title" and "body".');
  return { id: newId("note"), title: input.title, body: input.body, createdAt: now };
}

function findLesson(db: DeckData, lessonId: string): Lesson {
  const lesson = db.lessons.find((l) => l.id === lessonId);
  if (!lesson) throw new Error(`Unknown lesson_id "${lessonId}". Call compagnon_lesson first.`);
  return lesson;
}

export function addItems(dir: string, input: AddItemsInput): AddItemsResult {
  const now = Date.now();
  return mutate(dir, (db) => {
    const lesson = findLesson(db, input.lesson_id);
    lesson.notes = [...lesson.notes, ...(input.notes ?? []).map((note) => makeNote(note, now))];
    if (input.changes) lesson.changes = input.changes;
    if (input.summary) lesson.summary = input.summary;
    lesson.updatedAt = now;
    const cards = (input.flashcards ?? []).map((card) => makeCard(input.lesson_id, card, now));
    const quizzes = (input.quiz ?? []).map((quiz) => makeQuiz(input.lesson_id, quiz, now));
    db.cards.push(...cards);
    db.quizzes.push(...quizzes);
    return { cards, quizzes };
  });
}

export interface CompleteLessonInput {
  lesson_id: string;
  summary?: string;
  changes?: LessonChange[];
  concepts?: string[];
}

export interface MissedAnswer {
  question: string;
  chose: string;
  correct: string;
}

export interface CompleteLessonResult {
  lesson: Lesson;
  score: LessonScore;
  missed: MissedAnswer[];
  cards: number;
}

/** Close a lesson and return its recap — a partial score still completes (doc/06
 * §Invariants: a session that never answered everything can finish). */
export function completeLesson(dir: string, input: CompleteLessonInput): CompleteLessonResult {
  return mutate(dir, (db) => {
    const lesson = findLesson(db, input.lesson_id);
    if (input.summary) lesson.summary = input.summary;
    if (input.changes) lesson.changes = input.changes;
    if (input.concepts) lesson.concepts = [...input.concepts];
    const now = Date.now();
    lesson.status = "done";
    lesson.completedAt = now;
    lesson.updatedAt = now;
    const quizzes = db.quizzes.filter((q) => q.lessonId === input.lesson_id);
    return {
      lesson,
      score: lessonScore(db, input.lesson_id),
      missed: quizzes
        .filter((q) => q.attempts[0] && !q.attempts[0].correct)
        .map((q) => ({
          question: q.question,
          chose: q.options[q.attempts[0].chosen] ?? "",
          correct: q.options[q.answerIndex] ?? "",
        })),
      cards: db.cards.filter((c) => c.lessonId === input.lesson_id).length,
    };
  });
}

// ===========================================================================
// 5. Quiz grading and the report queue
// ===========================================================================

export interface AnswerQuizInput {
  quiz_id: string;
  chosen_index: number;
  source?: QuizSource;
}

export interface AnswerQuizResult {
  correct: boolean;
  chosen: string;
  correct_index: number;
  correct_answer: string;
  explanation: string;
  created_flashcard: string | null;
  lesson_score: LessonScore;
}

/**
 * Grade one answer — the ONLY grading path (server and `compagnon_answer` both call it).
 * A miss becomes a flashcard due in 10 minutes (doc/06 §Grading), once per quiz: the card
 * remembers `fromQuiz`, so a retry never duplicates it.
 */
export function answerQuiz(dir: string, input: AnswerQuizInput): AnswerQuizResult {
  const now = Date.now();
  const source = input.source ?? "agent";
  return mutate(dir, (db) => {
    const quiz = db.quizzes.find((q) => q.id === input.quiz_id);
    if (!quiz) throw new Error(`Unknown quiz_id "${input.quiz_id}".`);
    if (!Number.isInteger(input.chosen_index) || input.chosen_index < 0 || input.chosen_index >= quiz.options.length) {
      throw new Error(`chosen_index must be between 0 and ${quiz.options.length - 1}.`);
    }
    const correct = input.chosen_index === quiz.answerIndex;
    quiz.attempts.push({ at: now, chosen: input.chosen_index, correct, source, reported: source !== "dashboard" });
    logActivity(db, correct ? "quiz_correct" : "quiz_wrong", now);

    const firstTry = quiz.attempts[0].correct;
    let missCard: Card | null = null;
    const alreadyCarded = db.cards.some((c) => c.fromQuiz === quiz.id);
    if (!correct && !alreadyCarded) {
      missCard = makeCard(
        quiz.lessonId,
        {
          front: quiz.question,
          back: `${quiz.options[quiz.answerIndex]}${quiz.explanation ? `\n\n${quiz.explanation}` : ""}`,
          tags: [...quiz.tags, MISSED_TAG],
        },
        now,
        LAPSE_DELAY_MS,
      );
      missCard.fromQuiz = quiz.id;
      missCard.firstTry = firstTry;
      db.cards.push(missCard);
    }
    return {
      correct,
      chosen: quiz.options[input.chosen_index],
      correct_index: quiz.answerIndex,
      correct_answer: quiz.options[quiz.answerIndex],
      explanation: quiz.explanation,
      created_flashcard: missCard ? missCard.id : null,
      lesson_score: lessonScore(db, quiz.lessonId),
    };
  });
}

export interface UnreportedAnswer {
  question: string;
  correct: boolean;
  chose: string;
  answer: string;
}

/**
 * Dashboard answers the agent has not heard about yet; marks them reported so the same
 * item is NEVER handed back twice (doc/06). Deviation from lwc: the deck is written only
 * when something was actually reported — this runs in `before_agent_start`, and a no-op
 * rewrite must not fail on a read-only disk (learning never blocks a session, doc/09).
 */
export function takeUnreported(dir: string): UnreportedAnswer[] {
  return withDeckLock(dir, (): UnreportedAnswer[] => {
  const db = loadDeck(dir);
  const out: UnreportedAnswer[] = [];
  for (const quiz of db.quizzes) {
    for (const attempt of quiz.attempts) {
      if (attempt.reported !== false) continue;
      attempt.reported = true;
      out.push({
        question: quiz.question,
        correct: attempt.correct,
        chose: quiz.options[attempt.chosen] ?? "",
        answer: quiz.options[quiz.answerIndex] ?? "",
      });
    }
  }
  if (out.length > 0) saveDeck(db, dir);
  return out;
  });
}

// ===========================================================================
// 6. SM-2 (exact lwc `schedule`, due cards, grading)
// ===========================================================================

/**
 * Schedule `card` after `grade`, in place, and return it (lwc semantics).
 *
 * `again`  → lapses +1, interval 0, ease −0.2 (floor 1.3), due in 10 minutes.
 * `hard`   → interval ×1.2, ease −0.15.
 * `good`   → interval ×ease (1 day on a new card), ease unchanged.
 * `easy`   → interval ×ease×1.3 (3 days on a new card), ease +0.15.
 */
export function schedule(card: Card, grade: Grade, now: number = Date.now()): Card {
  const q = (GRADES as Record<string, number | undefined>)[grade];
  if (q === undefined) throw new Error("grade must be one of: again, hard, good, easy");
  card.reviews += 1;
  card.lastReviewed = now;
  if (q === 0) {
    card.lapses += 1;
    card.interval = 0;
    card.ease = Math.max(MIN_EASE, card.ease - 0.2);
    card.due = now + LAPSE_DELAY_MS;
    return card;
  }
  const prev = card.interval;
  const next = prev === 0 ? [0, 1, 1, 3][q] : prev * [0, 1.2, card.ease, card.ease * 1.3][q];
  card.ease = Math.max(MIN_EASE, card.ease + [0, -0.15, 0, 0.15][q]);
  card.interval = Math.max(1, Math.round(next * 10) / 10);
  card.due = now + card.interval * DAY_MS;
  return card;
}

export interface DueCardsOptions {
  limit?: number;
  tag?: string;
  include_upcoming?: boolean;
  now?: number;
}

export function dueCards(dir: string, opts: DueCardsOptions = {}): (Card & { lesson: string })[] {
  const db = loadDeck(dir);
  const now = opts.now ?? Date.now();
  const includeUpcoming = opts.include_upcoming ?? false;
  const limit = opts.limit ?? 20;
  return db.cards
    .filter((card) => (includeUpcoming || card.due <= now) && (!opts.tag || card.tags.includes(opts.tag)))
    .sort((a, b) => a.due - b.due)
    .slice(0, limit)
    .map((card) => ({ ...card, lesson: db.lessons.find((l) => l.id === card.lessonId)?.title ?? "" }));
}

export interface GradeCardInput {
  card_id: string;
  grade: Grade;
}

export interface GradeCardResult {
  card_id: string;
  next_due: string;
  interval_days: number;
}

export function gradeCard(dir: string, input: GradeCardInput): GradeCardResult {
  const now = Date.now();
  return mutate(dir, (db) => {
    const card = db.cards.find((c) => c.id === input.card_id);
    if (!card) throw new Error(`Unknown card_id "${input.card_id}".`);
    schedule(card, input.grade, now);
    logActivity(db, "review", now);
    return { card_id: input.card_id, next_due: new Date(card.due).toISOString(), interval_days: card.interval };
  });
}

// ===========================================================================
// 7. Views: Live tab and Progress tab
// ===========================================================================

/**
 * One lesson as the Live tab needs it: the quiz answer is included ONLY after the learner
 * answered — the correct answer is never sent before (doc/06 invariant).
 */
function liveView(db: DeckData, lesson: Lesson): LiveLesson {
  const quizzes = db.quizzes
    .filter((q) => q.lessonId === lesson.id)
    .map((q) => {
      const first = q.attempts[0];
      return {
        id: q.id,
        kind: q.kind,
        question: q.question,
        options: q.options,
        createdAt: q.createdAt,
        answered: first
          ? { chosen: first.chosen, correct: first.correct, correctIndex: q.answerIndex, explanation: q.explanation }
          : null,
      };
    });
  return {
    ...lesson,
    notes: lesson.notes,
    quizzes,
    cards: db.cards.filter((c) => c.lessonId === lesson.id).length,
    score: lessonScore(db, lesson.id),
  };
}

/** Live tab: newest lesson of EACH project if in progress or finished within 2 h —
 * several projects can build at once (doc/06 §Onglets). */
export function liveLessons(dir: string, now: number = Date.now()): LiveLesson[] {
  const db = loadDeck(dir);
  const newest = new Map<string, Lesson>();
  for (const lesson of db.lessons) newest.set(lesson.project, lesson); // stored oldest first
  return [...newest.values()]
    .filter((l) => l.status !== "done" || now - (l.completedAt ?? 0) <= LIVE_WINDOW_MS)
    .sort((a, b) => (b.updatedAt || b.createdAt) - (a.updatedAt || a.createdAt))
    .map((l) => liveView(db, l));
}

function streak(db: DeckData, now: number): number {
  const days = new Set(db.activity.map((a) => a.day));
  let n = 0;
  let t = now;
  if (!days.has(dayKey(t))) t -= DAY_MS; // the streak survives until you skip a full day
  while (days.has(dayKey(t))) {
    n += 1;
    t -= DAY_MS;
  }
  return n;
}

export function insights(db: DeckData, now: number = Date.now()): Insights {
  const days: DayInsight[] = [];
  for (let i = 13; i >= 0; i--) days.push({ day: dayKey(now - i * DAY_MS), correct: 0, missed: 0, reviews: 0 });
  const byDay = new Map(days.map((d) => [d.day, d]));
  for (const entry of db.activity) {
    const day = byDay.get(entry.day);
    if (!day) continue;
    if (entry.kind === "quiz_correct") day.correct += 1;
    else if (entry.kind === "quiz_wrong") day.missed += 1;
    else if (entry.kind === "review") day.reviews += 1;
  }

  // Per topic: honest first-try accuracy vs current standing (after retries).
  const byTag = new Map<string, TopicInsight>();
  const topic = (tag: string): TopicInsight => {
    let entry = byTag.get(tag);
    if (!entry) {
      entry = { tag, answered: 0, firstTry: 0, now: 0, cards: 0, lapses: 0, accuracy: 0 };
      byTag.set(tag, entry);
    }
    return entry;
  };
  for (const quiz of db.quizzes) {
    if (!quiz.attempts.length) continue;
    for (const tag of quiz.tags) {
      const entry = topic(tag);
      entry.answered += 1;
      if (quiz.attempts[0].correct) entry.firstTry += 1;
      if (quiz.attempts[quiz.attempts.length - 1].correct) entry.now += 1;
    }
  }
  for (const card of db.cards) {
    for (const tag of card.tags) {
      if (tag === MISSED_TAG) continue;
      const entry = topic(tag);
      entry.cards += 1;
      entry.lapses += card.lapses;
    }
  }
  const topics = [...byTag.values()]
    .filter((entry) => entry.answered > 0)
    .map((entry) => ({ ...entry, accuracy: Math.round((100 * entry.firstTry) / entry.answered) }))
    .sort((a, b) => a.accuracy - b.accuracy || b.answered - a.answered);

  const memory: MemoryBuckets = { new: 0, learning: 0, young: 0, mature: 0 };
  for (const card of db.cards) {
    if (!card.reviews) memory.new += 1;
    else if (card.interval < LEARNING_INTERVAL_DAYS) memory.learning += 1;
    else if (card.interval < MATURE_INTERVAL_DAYS) memory.young += 1;
    else memory.mature += 1;
  }

  const fixed = db.quizzes.filter(
    (q) => q.attempts.length > 1 && !q.attempts[0].correct && q.attempts[q.attempts.length - 1].correct,
  ).length;
  const concepts = new Set([...db.lessons.flatMap((l) => l.concepts), ...db.quizzes.flatMap((q) => q.tags)]);
  return {
    days,
    topics,
    memory,
    fixed,
    projects: new Set(db.lessons.map((l) => l.project)).size,
    concepts: concepts.size,
    answered14: days.reduce((n, d) => n + d.correct + d.missed, 0),
  };
}

/** Progress summary (lwc `progress`); `mode` intentionally absent — config.ts owns it. */
export function progress(dir: string, now: number = Date.now()): ProgressSummary {
  const db = loadDeck(dir);
  const firstTries = db.quizzes.filter((q) => q.attempts.length > 0).map((q) => q.attempts[0].correct);
  const weak = new Map<string, number>();
  const bump = (tag: string, n: number): void => {
    weak.set(tag, (weak.get(tag) ?? 0) + n);
  };
  for (const card of db.cards) for (const tag of card.tags) if (tag !== MISSED_TAG) bump(tag, card.lapses);
  for (const quiz of db.quizzes) {
    if (quiz.attempts[0] && !quiz.attempts[0].correct) for (const tag of quiz.tags) bump(tag, 1);
  }
  const weakest = [...weak.entries()]
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([tag]) => tag);
  return {
    lessons: db.lessons.length,
    cards: db.cards.length,
    cards_due: db.cards.filter((c) => c.due <= now).length,
    cards_mature: db.cards.filter((c) => c.interval >= MATURE_INTERVAL_DAYS).length,
    quizzes_answered: firstTries.length,
    first_try_accuracy: firstTries.length
      ? Math.round((100 * firstTries.filter(Boolean).length) / firstTries.length)
      : null,
    streak_days: streak(db, now),
    weakest_topics: weakest,
    insights: insights(db, now),
    recent_lessons: db.lessons
      .slice(-5)
      .reverse()
      .map((l) => ({ id: l.id, title: l.title, project: l.project, score: lessonScore(db, l.id) })),
  };
}

// ===========================================================================
// 8. Derived concepts (doc/06 §concepts.json)
// ===========================================================================

/** Two decimals, the precision doc/06 shows (`0.86`, `0.40`). */
function rate(successes: number, total: number): number {
  return Math.round((100 * successes) / total) / 100;
}

/**
 * Label every tag of the deck (cards AND quizzes, `missed` excluded) from the data alone
 * (doc/06 §concepts): `shaky` = ≥ 1 lapse or first-answer rate < 0.6; `solid` = nothing in
 * the learning zone, longest interval ≥ 21 days and first-answer rate ≥ 0.8; else
 * `exposed` — `solid` must be earned. Keys sorted → stable flushed file.
 */
export function deriveConcepts(db: DeckData, now: number = Date.now()): Record<string, ConceptState> {
  const groups = new Map<string, { cards: Card[]; quizzes: Quiz[] }>();
  const group = (tag: string): { cards: Card[]; quizzes: Quiz[] } => {
    let entry = groups.get(tag);
    if (!entry) {
      entry = { cards: [], quizzes: [] };
      groups.set(tag, entry);
    }
    return entry;
  };
  for (const card of db.cards) for (const tag of card.tags) if (tag !== MISSED_TAG) group(tag).cards.push(card);
  for (const quiz of db.quizzes) for (const tag of quiz.tags) if (tag !== MISSED_TAG) group(tag).quizzes.push(quiz);

  const out: Record<string, ConceptState> = {};
  for (const tag of [...groups.keys()].sort()) {
    const { cards, quizzes } = group(tag);
    const lapses = cards.reduce((n, card) => n + card.lapses, 0);
    const maxInterval = cards.reduce((n, card) => Math.max(n, card.interval), 0);
    const learning = cards.some((card) => card.interval < LEARNING_INTERVAL_DAYS);
    const answers: boolean[] = [];
    for (const quiz of quizzes) {
      const first = quiz.attempts[0];
      if (first) answers.push(first.correct);
    }
    for (const card of cards) if (card.firstTry !== null) answers.push(card.firstTry);
    const firstTry = answers.length ? rate(answers.filter(Boolean).length, answers.length) : null;
    // Loop, not Math.min(...spread): a mature deck can hold tens of thousands of cards.
    let firstAt = Number.POSITIVE_INFINITY;
    for (const card of cards) if (card.createdAt < firstAt) firstAt = card.createdAt;
    for (const quiz of quizzes) if (quiz.createdAt < firstAt) firstAt = quiz.createdAt;
    const since = Number.isFinite(firstAt) ? Math.max(0, Math.floor((now - firstAt) / DAY_MS)) : 0;
    let level: ConceptLevel;
    if (lapses > 0 || (firstTry !== null && firstTry < SHAKY_ACCURACY)) level = "shaky";
    else if (!learning && maxInterval >= MATURE_INTERVAL_DAYS && firstTry !== null && firstTry >= SOLID_ACCURACY) {
      level = "solid";
    } else level = "exposed";
    out[tag] = { level, since, firstTry, cards: cards.length, lapses };
  }
  return out;
}

/** Flush the derived levels to `concepts.json` atomically — best effort: runs on
 * `turn_end`, and a failed flush must never break a turn (regenerated next turn). */
export function writeConcepts(dir: string, now: number = Date.now()): void {
  try {
    writeAtomic(conceptsFilePath(dir), `${JSON.stringify(deriveConcepts(loadDeck(dir), now), null, 2)}\n`);
  } catch {
  }
}
