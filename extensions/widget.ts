/**
 * Progress widget — doc/06 §« Widget TUI », doc/08 §Matrice des modes.
 *
 * Three lines at most, plain strings (RPC-safe: no component, no theme, no
 * ANSI), under the editor (`placement: "belowEditor"`):
 *
 *   learnbuild ▸ Sessions · level 2 (ai-writes-with-gaps) · gate on · budget 3
 *   deck: 3 due (next: react-effects) · lesson: Sessions · progress: 12 cards
 *   dashboard: http://127.0.0.1:4747
 *
 * Two halves, on purpose:
 *
 * - `statusWidgetLines` is PURE: no clock, no I/O, no pi import at runtime (the
 *   only import is `import type`, erased before Node ever resolves it, so
 *   `node --test tests/widget.test.ts` works without a pi install). It owns the
 *   whole format contract and degrades field by field: an absent optional field
 *   drops its segment, it never prints "undefined".
 * - `registerWidget` is the glue: capture the context at `session_start` (or
 *   take the one the caller passes) and push the lines with
 *   `ctx.ui.setWidget("learnbuild", lines, { placement: "belowEditor" })`.
 *   index.ts calls `refresh()` on `turn_end` (doc/06 §« Rafraîchi sur
 *   turn_end ») and on `/learnbuild dashboard`; a missing snapshot never
 *   breaks the session.
 *
 * Modes (doc/08): TUI ✅ renders it; RPC ◐ the same call — `setWidget` is
 * already a fire-and-forget `extension_ui_request`, so the orchestrator's
 * client shows the info or ignores it; print/json ➖ silent no-op (the caller
 * sends the same information as text / notify).
 *
 * Where a snapshot field comes from (index.ts builds it on `turn_end`; the
 * views of `extensions/deck.ts` and the live state of the extension):
 *
 *   level / levelName   loadConfig().level + dial.ts levelSpec(level).name
 *   gateOn / shipped    the gate handle (armed? ship window of /learnbuild ship open?)
 *   budget              the gate handle's approved-write budget
 *   stepInfo            the build step the learner is on (optional, e.g. "Sessions")
 *   dueCount            progress(dir).cards_due   (or dueCards(dir).length)
 *   nextDueTag          dueCards(dir, { limit: 1 })[0]?.tags[0]
 *   lessonTitle         liveLessons(dir)[0]?.title — the live lesson (optional)
 *   totalCards          progress(dir).cards
 *   dashboardUrl        the running sidecar's URL (null before it starts)
 *
 * Never throws: the widget is decoration, and learning never prevents coding
 * (doc/09, doc/08 §1).
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";

/** Key the widget is registered under (`ctx.ui.setWidget`). */
export const WIDGET_KEY = "learnbuild";

/** Everything the widget renders. Absent optional fields drop their segment. */
export interface WidgetSnapshot {
  /** Autonomy dial, 0-5 (doc/05). */
  level: number;
  /** Dial name for that level (`dial.ts levelSpec`). */
  levelName: string;
  /** Is the gate armed right now? index.ts passes `enabled && !shipped` (doc/05). */
  gateOn: boolean;
  /** A `/learnbuild ship` window is open (the gate is bypassed until it ends). */
  shipped: boolean;
  /** Approved-write budget left in the armed gate (0 = writes still need approval). */
  budget: number;
  /** Step the build is on, e.g. "Sessions" or "step 4" — omitted when unknown. */
  stepInfo?: string;
  /** Cards due right now. */
  dueCount: number;
  /** Tag of the soonest due card (`react-effects`) — omitted when nothing is due. */
  nextDueTag?: string;
  /** Title of the live lesson — omitted when no lesson is running. */
  lessonTitle?: string;
  /** Every card of the global deck. */
  totalCards: number;
  /** `http://127.0.0.1:<port>`, or null while the dashboard is not started. */
  dashboardUrl: string | null;
}

/** Handle returned by `registerWidget`; the caller drives it. */
export interface WidgetHandle {
  /** TUI/RPC: repaint; print/json: silent no-op. Never throws. */
  refresh(snapshot: WidgetSnapshot, ctx?: ExtensionContext): void;
  /** TUI/RPC: remove the widget; print/json: silent no-op. Never throws. */
  clear(ctx?: ExtensionContext): void;
}

// ===========================================================================
// 1. Format — pure, RPC-safe strings
// ===========================================================================

/** One printable line: control characters, ANSI and newlines are flattened. */
function clean(value: unknown): string {
  if (typeof value !== "string") return "";
  return value
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** A finite number as an integer; anything else is "nothing to show". */
function whole(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? Math.trunc(value) : null;
}

/** "learnbuild ▸ <step> · level <n> (<name>) · gate <on|off>[ (shipped)][ · budget <n>]" */
function headerLine(s: Partial<WidgetSnapshot>): string {
  const parts: string[] = [];

  const step = clean(s.stepInfo);
  if (step) parts.push(step);

  const level = whole(s.level);
  if (level !== null) {
    const name = clean(s.levelName);
    parts.push(name ? `level ${level} (${name})` : `level ${level}`);
  }

  // A non-boolean `gateOn` says nothing: the gate segment is dropped rather
  // than guessed (a corrupted snapshot must not claim the gate is off).
  if (typeof s.gateOn === "boolean") {
    const shipped = s.shipped === true;
    const budget = whole(s.budget);
    let gate = `gate ${s.gateOn ? "on" : "off"}`;
    if (shipped) gate += " (shipped)";
    // The budget only means something while the gate is armed and not bypassed.
    else if (s.gateOn && budget !== null) gate += ` · budget ${budget}`;
    parts.push(gate);
  }

  return parts.length > 0 ? `learnbuild ▸ ${parts.join(" · ")}` : "learnbuild";
}

/** "deck: <n> due (next: <tag>) · lesson: <title> · progress: <n> cards" */
function deckLine(s: Partial<WidgetSnapshot>): string {
  const parts: string[] = [];

  const due = whole(s.dueCount);
  if (due !== null) {
    const tag = clean(s.nextDueTag);
    parts.push(tag ? `deck: ${due} due (next: ${tag})` : `deck: ${due} due`);
  }

  const lesson = clean(s.lessonTitle);
  if (lesson) parts.push(`lesson: ${lesson}`);

  const total = whole(s.totalCards);
  if (total !== null) parts.push(`progress: ${total} cards`);

  return parts.join(" · ");
}

/** "dashboard: <url>" — empty (line dropped) while the server is not started. */
function dashboardLine(s: Partial<WidgetSnapshot>): string {
  const url = clean(s.dashboardUrl);
  return url ? `dashboard: ${url}` : "";
}

/**
 * The widget lines for one snapshot: 2 lines normally, 3 once the dashboard is
 * up (`dashboardUrl: null` ⇒ no third line), never more. Pure and total — a
 * partial object from a broken caller renders what it can and prints no
 * "undefined".
 */
export function statusWidgetLines(s: WidgetSnapshot): string[] {
  const snap = (s ?? {}) as Partial<WidgetSnapshot>;
  return [headerLine(snap), deckLine(snap), dashboardLine(snap)].filter((line) => line.length > 0);
}

// ===========================================================================
// 2. Glue — capture the context, paint, never throw
// ===========================================================================

/** TUI renders the widget; RPC forwards it as a fire-and-forget request. */
function drawsWidget(mode: unknown): boolean {
  return mode === "tui" || mode === "rpc";
}

/**
 * Register the `learnbuild` widget and return the handle index.ts drives.
 *
 * The context is captured on `session_start` so a caller that only has a
 * snapshot can still repaint; `refresh`/`clear` also accept the live context
 * of a `turn_end` handler, which is the freshest mode/ui available. Without a
 * context, or in print/json, everything is a silent no-op.
 */
export function registerWidget(pi: ExtensionAPI): WidgetHandle {
  let captured: ExtensionContext | undefined;

  try {
    pi.on("session_start", (_event, ctx) => {
      if (ctx) captured = ctx;
    });
  } catch {
    /* no capture is not fatal: refresh() also takes a ctx */
  }

  const push = (ctx: ExtensionContext | undefined, lines: string[] | undefined): void => {
    try {
      const target = ctx ?? captured;
      if (!target) return; // never rendered: nothing to repaint
      if (!drawsWidget(target.mode)) return; // print/json: silent no-op
      const ui = target.ui;
      if (!ui || typeof ui.setWidget !== "function") return;
      ui.setWidget(WIDGET_KEY, lines, { placement: "belowEditor" });
    } catch {
      // Decoration must never break a session (doc/08 §1).
    }
  };

  return {
    refresh(snapshot, ctx) {
      try {
        push(ctx, statusWidgetLines(snapshot));
      } catch {
        /* malformed snapshot: keep the previous widget */
      }
    },
    clear(ctx) {
      push(ctx, undefined);
    },
  };
}
