/**
 * Progress widget (doc/06 §« Widget TUI », doc/08 §Matrice des modes): ≤3 plain
 * lines under the editor. `statusWidgetLines` is PURE — no clock, no I/O, no runtime
 * pi import (`import type` only, so `node --test` works without pi) — and degrades
 * field by field (an absent optional field drops its segment). `registerWidget` is
 * the glue (TUI/RPC setWidget; print/json no-op); index.ts builds the snapshot on
 * turn_end. Constraints (doc/09): the glue never throws (doc/08 §1).
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";

export const WIDGET_KEY = "compagnon";

export interface WidgetSnapshot {
  level: number;
  levelName: string;
  gateOn: boolean;
  /** A `/compagnon ship` window is open (the gate is bypassed until it ends). */
  shipped: boolean;
  /** Approved-write budget left in the armed gate (0 = writes still need approval). */
  budget: number;
  stepInfo?: string;
  dueCount: number;
  nextDueTag?: string;
  lessonTitle?: string;
  totalCards: number;
  /** `http://127.0.0.1:<port>`, or null while the dashboard is not started. */
  dashboardUrl: string | null;
}

export interface WidgetHandle {
  refresh(snapshot: WidgetSnapshot, ctx?: ExtensionContext): void;
  clear(ctx?: ExtensionContext): void;
}

// 1. Format — pure, RPC-safe strings

function clean(value: unknown): string {
  if (typeof value !== "string") return "";
  return value
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function whole(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? Math.trunc(value) : null;
}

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

  return parts.length > 0 ? `compagnon ▸ ${parts.join(" · ")}` : "compagnon";
}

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

function dashboardLine(s: Partial<WidgetSnapshot>): string {
  const url = clean(s.dashboardUrl);
  return url ? `dashboard: ${url}` : "";
}

/**
 * The widget lines for one snapshot: 2 normally, 3 once the dashboard is up,
 * never more — a partial snapshot renders what it can, never "undefined".
 */
export function statusWidgetLines(s: WidgetSnapshot): string[] {
  const snap = (s ?? {}) as Partial<WidgetSnapshot>;
  return [headerLine(snap), deckLine(snap), dashboardLine(snap)].filter((line) => line.length > 0);
}

// 2. Glue — capture the context, paint, never throw

/** TUI renders the widget; RPC forwards it as a fire-and-forget request. */
function drawsWidget(mode: unknown): boolean {
  return mode === "tui" || mode === "rpc";
}

/**
 * Register the `compagnon` widget and return the handle index.ts drives: the
 * context is captured on `session_start` (refresh/clear also accept a live ctx);
 * without a context, or in print/json, everything is a silent no-op.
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
