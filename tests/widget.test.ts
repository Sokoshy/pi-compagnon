/**
 * Widget — `statusWidgetLines` (the format contract, doc/06 §« Widget TUI »)
 * and the `registerWidget` glue (doc/08 §Matrice des modes).
 *
 * The formatter is pure: the snapshot in, the lines out, nothing else. These
 * tests pin the exact strings, the 3-line ceiling, the graceful degradation
 * ("absent field ⇒ segment omitted", never "undefined") and the RPC-safety of
 * every line (plain single-line strings: no component, no theme, no ANSI).
 *
 * The glue is tested with a fake `ExtensionAPI`/`ExtensionContext` — this file
 * never imports the pi runtime, only `import type`, so `node --test` needs no
 * pi install (same constraint as `extensions/widget.ts`).
 *
 * Run: `node --test tests/widget.test.ts`
 */

import { test } from "node:test";
import assert from "node:assert/strict";

import { WIDGET_KEY, registerWidget, statusWidgetLines } from "../extensions/widget.ts";
import type { WidgetSnapshot } from "../extensions/widget.ts";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

/** A complete snapshot: every field filled, dashboard up. */
function snapshot(overrides: Partial<WidgetSnapshot> = {}): WidgetSnapshot {
  return {
    level: 2,
    levelName: "ai-writes-with-gaps",
    gateOn: true,
    shipped: false,
    budget: 3,
    stepInfo: "Sessions",
    dueCount: 3,
    nextDueTag: "react-effects",
    lessonTitle: "Sessions",
    totalCards: 12,
    dashboardUrl: "http://127.0.0.1:4747",
    ...overrides,
  };
}

/** Control characters (ANSI/ESC included) and line breaks break a widget row. */
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;

interface WidgetCall {
  key: string;
  content: string[] | undefined;
  options: unknown;
  /** The receiver of `setWidget`: the call must not lose `this`. */
  self: unknown;
}

/** A `ctx.ui` that records what the widget pushed. */
function fakeUi() {
  const calls: WidgetCall[] = [];
  const ui = {
    setWidget(this: unknown, key: string, content: string[] | undefined, options?: unknown) {
      calls.push({ key, content, options, self: this });
    },
  };
  return { ui, calls };
}

type Handler = (event: unknown, ctx: ExtensionContext) => unknown;

/** A `pi` that stores the handlers `registerWidget` attaches. */
function fakePi(onThrows = false) {
  const handlers = new Map<string, Handler[]>();
  const pi = {
    on(name: string, handler: Handler) {
      if (onThrows) throw new Error("gateway says no");
      const list = handlers.get(name) ?? [];
      list.push(handler);
      handlers.set(name, list);
    },
  };
  return {
    pi: pi as unknown as ExtensionAPI,
    /** Fire `session_start` the way pi does, for every registered handler. */
    start(ctx: ExtensionContext) {
      for (const handler of handlers.get("session_start") ?? []) handler({ reason: "start" }, ctx);
    },
  };
}

function fakeCtx(mode: string, ui: unknown, hasUI = mode !== "print" && mode !== "json") {
  return { mode, hasUI, ui } as unknown as ExtensionContext;
}

// ---------------------------------------------------------------------------
// statusWidgetLines — the format
// ---------------------------------------------------------------------------

test("complete snapshot → exactly 3 lines, doc/06 model", () => {
  assert.deepEqual(statusWidgetLines(snapshot()), [
    "learnbuild ▸ Sessions · level 2 (ai-writes-with-gaps) · gate on · budget 3",
    "deck: 3 due (next: react-effects) · lesson: Sessions · progress: 12 cards",
    "dashboard: http://127.0.0.1:4747",
  ]);
});

test("dashboardUrl null (server not started) → 2 lines", () => {
  const lines = statusWidgetLines(snapshot({ dashboardUrl: null }));
  assert.equal(lines.length, 2);
  assert.deepEqual(lines, [
    "learnbuild ▸ Sessions · level 2 (ai-writes-with-gaps) · gate on · budget 3",
    "deck: 3 due (next: react-effects) · lesson: Sessions · progress: 12 cards",
  ]);
  assert.ok(!lines.some((line) => line.startsWith("dashboard:")));
});

test("an empty or blank dashboardUrl is not a dashboard line either", () => {
  assert.equal(statusWidgetLines(snapshot({ dashboardUrl: "" })).length, 2);
  assert.equal(statusWidgetLines(snapshot({ dashboardUrl: "   " })).length, 2);
});

test("absent optional fields drop their segment (no 'undefined', no 'null')", () => {
  const lines = statusWidgetLines(snapshot({ stepInfo: undefined, nextDueTag: undefined, lessonTitle: undefined }));
  assert.deepEqual(lines, [
    "learnbuild ▸ level 2 (ai-writes-with-gaps) · gate on · budget 3",
    "deck: 3 due · progress: 12 cards",
    "dashboard: http://127.0.0.1:4747",
  ]);
  for (const line of lines) {
    assert.ok(!line.includes("undefined"), `"${line}" must not print undefined`);
    assert.ok(!line.includes("null"), `"${line}" must not print null`);
    assert.ok(!line.includes("NaN"), `"${line}" must not print NaN`);
  }
});

test("a zero is data, not an absent field: '0 due' stays on the line", () => {
  const lines = statusWidgetLines(snapshot({ dueCount: 0, nextDueTag: undefined, totalCards: 0 }));
  assert.deepEqual(lines, [
    "learnbuild ▸ Sessions · level 2 (ai-writes-with-gaps) · gate on · budget 3",
    "deck: 0 due · lesson: Sessions · progress: 0 cards",
    "dashboard: http://127.0.0.1:4747",
  ]);
});

test("every line is a plain single-line string — RPC-safe, no ANSI", () => {
  const cases: WidgetSnapshot[] = [
    snapshot(),
    snapshot({ dashboardUrl: null }),
    snapshot({ stepInfo: undefined, nextDueTag: undefined, lessonTitle: undefined }),
    snapshot({ stepInfo: "  Ses\nsions  ", lessonTitle: "Ses\u001b[31msions\u0007", nextDueTag: "react\neffects" }),
  ];
  for (const s of cases) {
    const lines = statusWidgetLines(s);
    assert.ok(lines.length >= 1 && lines.length <= 3, "1 to 3 lines, never more");
    for (const line of lines) {
      assert.equal(typeof line, "string");
      assert.ok(line.length > 0, "no empty line");
      assert.ok(!CONTROL.test(line), `control characters leaked: ${JSON.stringify(line)}`);
      assert.equal(line, line.trim(), "no padding");
      assert.ok(!line.includes("  "), "no double space");
    }
  }
});

test("stepInfo, lesson titles and tags are flattened onto one line", () => {
  const lines = statusWidgetLines(
    snapshot({ stepInfo: "  Ses\nsions  ", lessonTitle: "\u001b[1mSessions\u001b[0m", nextDueTag: "  " }),
  );
  assert.equal(lines[0], "learnbuild ▸ Ses sions · level 2 (ai-writes-with-gaps) · gate on · budget 3");
  let lesson: string | undefined;
  for (const line of lines) if (line.includes("lesson:")) lesson = line;
  assert.ok(lesson?.includes("lesson: [1mSessions [0m"), "ESC is flattened to a space, the rest is kept");
  assert.ok(!lines.some((line) => line.includes("next:")));
});

test("line 1 carries the dial and the gate, line 2 the deck, the lesson and the total", () => {
  const lines = statusWidgetLines(snapshot());
  assert.ok(lines[0].includes("level 2"));
  assert.ok(lines[0].includes("gate on"));
  assert.ok(lines[1].includes("3 due"));
  assert.ok(lines[1].includes("lesson: Sessions"));
  assert.ok(lines[1].includes("12 cards"));
});

test("gate off never claims a budget; a versioned snapshot never invents one", () => {
  assert.deepEqual(statusWidgetLines(snapshot({ gateOn: false, budget: 12, dashboardUrl: null })), [
    "learnbuild ▸ Sessions · level 2 (ai-writes-with-gaps) · gate off",
    "deck: 3 due (next: react-effects) · lesson: Sessions · progress: 12 cards",
  ]);
  // A freshly approved step has budget 0: still shown, it means "nothing left".
  assert.ok(statusWidgetLines(snapshot({ budget: 0 }))[0].endsWith("· budget 0"));
});

test("an open ship window is named and hides the budget (gate bypassed)", () => {
  // index.ts reports `gateOn: armed && !shipped`, `shipped: isShipped()`.
  const lines = statusWidgetLines(snapshot({ gateOn: false, shipped: true, budget: 4, dashboardUrl: null }));
  assert.equal(lines[0], "learnbuild ▸ Sessions · level 2 (ai-writes-with-gaps) · gate off (shipped)");
});

test("a snapshot from a broken caller is total: no throw, no lie", () => {
  assert.deepEqual(statusWidgetLines({} as WidgetSnapshot), ["learnbuild"]);
  assert.deepEqual(statusWidgetLines(undefined as unknown as WidgetSnapshot), ["learnbuild"]);

  const lines = statusWidgetLines({
    level: Number.NaN,
    levelName: "skeletons",
    gateOn: "on",
    dueCount: Number.POSITIVE_INFINITY,
    totalCards: "many",
    dashboardUrl: 42,
  } as unknown as WidgetSnapshot);
  assert.deepEqual(lines, ["learnbuild"], "nothing numeric to say → nothing claimed");
});

test("a half snapshot renders only what it knows", () => {
  const lines = statusWidgetLines({
    level: 4.7,
    levelName: "",
    gateOn: true,
    dueCount: 2.9,
    totalCards: 12,
    dashboardUrl: null,
  } as WidgetSnapshot);
  // No `budget` field here: the segment is dropped instead of invented.
  assert.deepEqual(lines, ["learnbuild ▸ level 4 · gate on", "deck: 2 due · progress: 12 cards"]);
});

// ---------------------------------------------------------------------------
// registerWidget — the glue
// ---------------------------------------------------------------------------

test("print and json are silent no-ops (doc/08: widget ➖)", () => {
  for (const mode of ["print", "json"]) {
    const { pi, start } = fakePi();
    const { ui, calls } = fakeUi();
    const widget = registerWidget(pi);
    start(fakeCtx(mode, ui));
    widget.refresh(snapshot());
    widget.refresh(snapshot(), fakeCtx(mode, ui));
    widget.clear();
    assert.equal(calls.length, 0, `${mode} must not call setWidget`);
  }
});

test("tui paints below the editor with plain lines", () => {
  const { pi, start } = fakePi();
  const { ui, calls } = fakeUi();
  const widget = registerWidget(pi);
  start(fakeCtx("tui", ui));
  widget.refresh(snapshot());

  assert.equal(calls.length, 1);
  assert.equal(calls[0].key, WIDGET_KEY);
  assert.deepEqual(calls[0].content, statusWidgetLines(snapshot()));
  assert.deepEqual(calls[0].options, { placement: "belowEditor" });
  assert.equal(calls[0].self, ui, "setWidget keeps its receiver");
});

test("rpc forwards the same request (fire-and-forget extension_ui_request)", () => {
  const { pi } = fakePi();
  const { ui, calls } = fakeUi();
  const widget = registerWidget(pi);
  widget.refresh(snapshot(), fakeCtx("rpc", ui));
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].options, { placement: "belowEditor" });
});

test("a ctx passed to refresh beats the captured one (turn_end is freshest)", () => {
  const { pi, start } = fakePi();
  const captured = fakeUi();
  const live = fakeUi();
  const widget = registerWidget(pi);
  start(fakeCtx("print", captured.ui));
  widget.refresh(snapshot(), fakeCtx("tui", live.ui));
  assert.equal(captured.calls.length, 0);
  assert.equal(live.calls.length, 1);
});

test("without any context (or without ui) refresh and clear stay harmless", () => {
  const { pi } = fakePi();
  const widget = registerWidget(pi);
  assert.doesNotThrow(() => widget.refresh(snapshot()));
  assert.doesNotThrow(() => widget.clear());

  const { pi: pi2, start } = fakePi();
  const widget2 = registerWidget(pi2);
  start(fakeCtx("tui", undefined));
  assert.doesNotThrow(() => widget2.refresh(snapshot()));
  assert.doesNotThrow(() => widget2.clear());
});

test("clear removes the widget in tui/rpc and does nothing elsewhere", () => {
  const { pi, start } = fakePi();
  const { ui, calls } = fakeUi();
  const widget = registerWidget(pi);
  start(fakeCtx("tui", ui));
  widget.clear();
  assert.deepEqual(calls, [{ key: WIDGET_KEY, content: undefined, options: { placement: "belowEditor" }, self: ui }]);

  const rpc = fakeUi();
  widget.clear(fakeCtx("rpc", rpc.ui));
  assert.equal(rpc.calls.length, 1);

  const print = fakeUi();
  widget.clear(fakeCtx("print", print.ui));
  assert.equal(print.calls.length, 0);
});

test("a throwing setWidget never escapes refresh/clear (decoration, not a gate)", () => {
  const throwing = {
    setWidget() {
      throw new Error("terminal is gone");
    },
  };
  const { pi, start } = fakePi();
  const widget = registerWidget(pi);
  start(fakeCtx("tui", throwing));
  assert.doesNotThrow(() => widget.refresh(snapshot()));
  assert.doesNotThrow(() => widget.clear());
});

test("a pi that refuses the session_start hook does not break registration", () => {
  const { pi } = fakePi(true);
  const widget = registerWidget(pi);
  const { ui, calls } = fakeUi();
  assert.doesNotThrow(() => widget.refresh(snapshot(), fakeCtx("tui", ui)));
  assert.equal(calls.length, 1);
});
