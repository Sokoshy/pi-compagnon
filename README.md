# pi-compagnon

> **You build. AI writes.** — Learn development by building a real app.
> The AI writes the code; you design, decide and validate. Never the other way around.

> **Status: v0.1 shipped** — all phases delivered (skill, extension, dashboard, builder, non-software
> domains), 192 tests green, real E2E. Docs: [`doc/`](doc/) (French) ·
> [README en français](README.fr.md)

---

## Why

`pi-compagnon` teaches **in both directions**: you learn to design (the AI asks for *your* approach
before every decision), and you understand the code it writes (lessons + diff walkthrough). The
build is never slowed down by learning: learning lives **in parallel**, in the dashboard — never
as an interruption.

What it replaces and improves on: no hard doc-lookup dependency, no quizzes interrupting the LLM
(a notification instead), a real progress dashboard, memory of what you saw/validated/missed, and
proactive capture — you never have to trigger anything.

## What it does

- **Checkpoints** (from vibe-wise): Build (your approach first) → Design (you confirm) →
  Implementation (you authorize) → implementation report (you validate).
- **3-level builder**: `hc` terminal (default), bundled pi subagent (fallback), main agent (last
  resort). Same contract: approved step → code → diff → validation.
- **Autonomy dial 0–5** (from socratiskill): default **1** = "AI builds, I validate"; up to
  **5** = "I write all the code".
- **Optional mechanical gate** (from socratiskill): blocks edits until a checkpoint is approved.
  Escape hatch: `ship`.
- **Local web dashboard** (from learn-with-claude): lessons, quizzes, SM-2 flashcards, progress —
  on `http://127.0.0.1:4747`. The session **never waits** for a quiz answer.
- **Global SM-2 deck** across projects (`~/.compagnon/pi/deck.json`) + derived concept levels
  (`concepts.json`). Wrong answers come back in 10 minutes.
- **Proactive**: captures what you saw/validated/missed on its own (`turn_end` hook).
- **Portable**: works everywhere `pi --mode rpc` works (T3 Code, Paseo, PandaCode, MonoCode…)
  and in every pi mode (TUI, print, json, rpc). herdr-app/hc = comfort only, never a dependency.

**Not only software**: the `Domain` field of `profile.md` (default `software development`) activates
the [domain lexicon](reference/domain-lexicon.md) — write a novel, compose music, design a board
game: same checkpoints, same SM-2 cards, in YOUR words, never imposed dev vocabulary.

## Install

```bash
pi install git:github.com/Sokoshy/pi-compagnon
```

No external dependency required (no Python, no Context7, no MCP). Doc lookup is optional.

## Quick start

```text
/compagnon learn
> Add a login system to my app
```

First time: onboarding (one question at a time). Then the AI asks for **your** approach before
proposing anything. Every session is restored automatically (no re-onboarding).

## How a session runs

1. **Onboarding** (once per project) → state in `.compagnon/`
2. **✦ Build checkpoint** → the AI asks for your approach and waits
3. **✦ Design checkpoint** → design + trade-offs → `Confirm and continue` / `Discuss`
4. **✦ Implementation checkpoint** → `Implement this step` → **the builder writes the code**
5. **Implementation report** → what/why/tests → you validate
6. **In parallel, never blocking**: lessons + flashcards in the dashboard, proactive capture,
   pending quizzes in the TUI widget (never an interruption)

Full detail: [`doc/01-PARCOURS-SESSION.md`](doc/01-PARCOURS-SESSION.md)

## Commands

| Command | Effect |
|---|---|
| `/compagnon learn [topic]` | Activate/resume learning mode (onboarding if needed) |
| `/compagnon pause` | Pause (`Learning mode: paused`, no more checkpoints) |
| `/compagnon resume` | Resume |
| `/compagnon status` | Level, gate, mode, due cards, live lesson, dashboard URL |
| `/compagnon reset` | Reset notes (preview → confirmation → backup) |
| `/compagnon level <0-5>` | Set the autonomy dial (see table below) |
| `/compagnon ship [min] <reason>` | Disarm the gate for N minutes (default 10), never questioned |
| `/compagnon gate on\|off` | Mechanical gate on edits (default: off) |
| `/compagnon mode sidecar\|inline\|light\|off` | Where learning lives (default: sidecar = dashboard) |
| `/compagnon dashboard` | Start the server if needed and show the URL (no browser) |
| `/compagnon dashboard open` | Show the URL and open it in the system browser (if a UI exists) |
| `/compagnon dashboard auto-open on\|off` | Persist `dashboard.autoOpen` in `config.json` (browser auto-open at launch) |
| `/compagnon builder auto\|hc\|subagent` | Force the builder adapter for the session (default: auto = hc if available; persisted globally). Precedence: this command > `Builder:` line in the project's `.compagnon/profile.md` > global `config.json` |
| `/skill:compagnon` | Direct skill invocation (without the extension command) |

## The dial (autonomy levels)

| Level | Who writes | |
|---|---|---|
| 0 | — | Learning mode disabled |
| **1** | **AI writes everything, you validate** | **Default** |
| 2 | AI writes everything + a few holes marked `TO COMPLETE` for you | |
| 3 | AI writes skeletons/signatures, **you fill the bodies** | |
| 4 | You write almost everything, AI gives hints and short examples | |
| 5 | You write everything, AI writes nothing | "Chiron" philosophy |

## The builder (3 levels, same contract: approved step → code → diff → you validate)

| Level | When | How |
|---|---|---|
| 1. **hc terminal** | `hc` available | `hc run --bg --name compagnon-builder-<pid>-N pi -na --agent-dir <tmp> "<step>"` → `hc wait` + `hc read --json` → `git diff` → validation. Herdr pane if Herdr runs, CLI otherwise. A startup watchdog re-pends the step as soon as the child prints a provider failure (seconds), and never lets it idle past 90 s, instead of waiting 15 min. |
| 2. **Bundled pi subagent** | hc unavailable | Internal spawn `pi --mode json -p --no-session -na --agent-dir <tmp> --append-system-prompt <compagnon-builder>` → isolated pi process → diff → validation. |
| 3. **Main agent** | No spawn possible | Codes inline (equivalent to dial level 1). |

Per-project override: a `Builder: auto|hc|subagent|external <name>` line in `.compagnon/profile.md` (e.g. `Builder: external t3code`). `external` disables the internal builder for that project — approvals grant the write budget to the main agent, and the session-restore message injects the instruction + the embedded builder prompt so the LLM delegates each approved step to a sub-agent orchestrated by the named tool (T3 Code `delegate_task`, …). The builder also inherits the session's live provider/model (tracked on every `model_select`) and fails fast before spawning when the provider has no credentials. The child is a normal pi session (all extensions load) run from a throwaway `--agent-dir` whose settings.json omits pi-compagnon — the learning gate can never block it — and whose auth.json the child can resolve (env-sourced keys are injected as an api_key entry). A startup watchdog stops a child that cannot authenticate (first fatal line, or 90 s without a turn) instead of waiting for the 15 min timeout, and a child whose agent dir cannot be prepared fails fast rather than running with the learning gate loaded. See `doc/07-BUILDER.md`.

## Dashboard

`http://127.0.0.1:4747` (port scan if busy), served by the extension, loopback-only bind.
Tabs: **Live** (current lesson) · **Review** (due cards) · **Quiz** · **Lessons** · **Progress**
(streak, weakest-first topics, memory strength). The server starts automatically at
session start unless mode is `off`. The browser auto-opens once per TUI session only if
`dashboard.autoOpen` is true (default **false**); otherwise `/compagnon dashboard open`
opens it manually. Permanent link in the TUI widget. Dashboard answers are
graded server-side and reported to the next turn in one line ("Missed: … → clarify in ONE
phrase"). **The session never waits for a quiz answer.**

## State & memory

| Where | What |
|---|---|
| `<project>/.compagnon/` | `profile.md`, `progress.md` (decisions + pending), `project-map.md`, `backups/` — **shared**, same learner |
| `~/.compagnon/pi/` | `learner.md` (**global** learner profile, reused across projects), `deck.json` (**global** SM-2 deck across projects), `concepts.json` (derived levels), `config.json` |

Global state is per-harness (`pi/` here, `opencode/` for the OpenCode twin) so two harnesses never
fight over one deck. On first start, `config.json`/`deck.json`/`concepts.json` migrate once from the
legacy `~/.compagnon/` (left intact, marked `.migrated-pi`); the project `.compagnon/` stays shared.
The global `learner.md` (experience, overall goal, preferences) is reused by every project; the
project `profile.md` stays local and overrides those preferences per project.

## Portability

Target: **"works everywhere `pi --mode rpc` works"** — T3 Code, Paseo, PandaCode and MonoCode have
pi as a native provider (RPC). The web dashboard = universal surface (any browser). In UI-less
modes: dialogs via JSON protocol (RPC) or text questions with numbered options (print/json).
Never any screen parsing, never a hard block without UI. Detail: [`doc/08-PORTABILITE.md`](doc/08-PORTABILITE.md)

## Configuration (`~/.compagnon/pi/config.json`)

```jsonc
{
  "level": 1,               // dial 0-5
  "gate": "off",            // "on" | "off"
  "mode": "sidecar",        // sidecar | inline | light | off
  "builder": "auto",        // auto | hc | subagent
  "dashboard": { "autoOpen": false, "port": 4747 } // browser auto-open at session start (default false)
}
```

## Documentation

| File | Contents |
|---|---|
| [`doc/00-VISION.md`](doc/00-VISION.md) | Problem, goals, non-goals, principles |
| [`doc/01-PARCOURS-SESSION.md`](doc/01-PARCOURS-SESSION.md) | A→Z session walkthrough, dialogue examples |
| [`doc/02-CHECKPOINTS.md`](doc/02-CHECKPOINTS.md) | Checkpoint spec + `compagnon_question` tool |
| [`doc/03-ETAT-APPRENANT.md`](doc/03-ETAT-APPRENANT.md) | `.compagnon/`, discovery, restore, reset, onboarding |
| [`doc/04-COMMANDES.md`](doc/04-COMMANDES.md) | Full command reference |
| [`doc/05-DIAL-ET-GATE.md`](doc/05-DIAL-ET-GATE.md) | Levels 0–5, gate, exemptions, budget, `ship` |
| [`doc/06-DASHBOARD-ET-SM2.md`](doc/06-DASHBOARD-ET-SM2.md) | Server, tabs, SM-2, deck, `concepts.json` |
| [`doc/07-BUILDER.md`](doc/07-BUILDER.md) | The 3 builder levels, contracts, cleanup |
| [`doc/08-PORTABILITE.md`](doc/08-PORTABILITE.md) | pi modes, capability matrix, orchestrators, rules |
| [`doc/09-ARCHITECTURE.md`](doc/09-ARCHITECTURE.md) | Tree, files, tools, events, tests |
| [`doc/10-PHASES-ET-CRITERES.md`](doc/10-PHASES-ET-CRITERES.md) | Phases 0→5, acceptance criteria, doc↔code reconciliation |
| [`doc/11-SOURCES-ET-CREDITS.md`](doc/11-SOURCES-ET-CREDITS.md) | Mix sources, licenses, rejected ones and why |

*(The `doc/` folder is written in French — the code of record.)*

## Credits & licenses

A mix of three MIT projects, adapted for pi: **[vibe-wise](https://github.com/nykooi1/vibe-wise)**
(checkpoints, pedagogy, state) · **[socratiskill](https://github.com/VicBa2000/socratiskill)**
(dial, gate) · **[learn-with-claude](https://github.com/babakhalid/learn-with-claude)** (dashboard,
SM-2, parallel learning). Patterns: [pi-teach](https://github.com/joshrnoll/pi-teach) (in-process
web server), pi's `subagent` example (spawn). See
[`doc/11-SOURCES-ET-CREDITS.md`](doc/11-SOURCES-ET-CREDITS.md).

License: MIT (source notices preserved).
