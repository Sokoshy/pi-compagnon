/**
 * Builder adapter for pi-compagnon — a pure module (doc/07-BUILDER.md).
 *
 * An approved step (doc/05 §gate: approval is scoped to the step) is
 * implemented by an external executor while the main agent (teacher) prepares
 * the pedagogy in parallel. Three levels, selected by `config.builder`
 * (extensions/config.ts `CompagnonBuilder`: "auto" | "hc" | "subagent"; "inline" is a
 * runtime-only mode):
 *
 *   1. hc terminal — `hc run --bg --name compagnon-builder-<N> [--label herdr.*]
 *      --cwd <repo> -- pi "<step>"`, then `hc wait` + `hc get --json` +
 *      `hc read --json --lines N` (CLI only: never screen parsing, never
 *      `hc send` from the extension), then `hc kill` + `hc rm`.
 *      The `herdr.*` labels are display-only; no code here interprets them.
 *   2. bundled pi subagent — `getPiInvocation()` ported verbatim from pi
 *      `examples/extensions/subagent/index.ts` (Bun compiled-binary case
 *      included), spawned as
 *      `pi --mode json -p --no-session --append-system-prompt <tmp>/compagnon-builder.md
 *       --tools read,write,edit,bash,grep,find,codemode [--model <m>]
 *       "Task: <step>"` in `repo`; NDJSON stdout parsed (message_end);
 *      SIGTERM then SIGKILL (5 s) on abort/timeout.
 *   3. inline — the main agent implements the step itself (already dial 1).
 *
 * hc is an OPTIONAL adapter with fallback (doc/08 rule 6): auto = hc if the
 * binary is reachable, otherwise subagent — never a hard failure. An explicit
 * `hc` mode also falls back to level 2 when hc is missing. Level 3 is used
 * when no spawn is possible AND mode is auto, or when mode is "inline".
 *
 * Contract: doc/07 (levels, échecs, cleanup, one builder at a time — never
 * two builders on the same repo), doc/08 (hc never required), doc/09
 * (arborescence row builder.ts + compagnon-builder.md), doc/05 §gate.
 *
 * Constraints (doc/09 + task): pure — `node:*` built-ins ONLY, no pi import;
 * erasable TypeScript (no enum/namespace/parameter properties); the module
 * never throws — `run()` always resolves (ok:false on failure); nothing
 * outside this file is modified (`compagnon-builder.md` is embedded below as a const,
 * written to a 0600 file in a mkdtemp dir at first use).
 *
 * AUTO-AUDIT — 10 attack vectors, covered by construction:
 *   1. hc absent (mode auto)          → detectHcAvailable() false → level 2.
 *   2. mode "hc" forced, hc absent    → resolveBuilderLevel() → level 2.
 *   3. Bun compiled binary            → getPiInvocation() handles argv[1]
 *      "/$bunfs/root/..." (POSIX) and "B:/~BUN/root/..." (Windows).
 *   4. timeout (15 min, hard-coded)   → kill child/terminal, ok:false
 *      "step re-pending" (doc/07 §Échecs: error preserved, step re-presented).
 *   5. abort / cleanup()              → SIGTERM, then SIGKILL after 5 s.
 *   6. shell injection in step.text (e.g. "; rm -rf /") → step.text is always
 *      ONE argv element of spawn(cmd, args) with shell:false (and `--` before
 *      the program for hc) — never a shell string; no eval; stderr is kept
 *      for diagnostics only, never parsed as control data.
 *   7. double run                     → one promise at a time; a second
 *      run() resolves ok:false "a builder is already running".
 *   8. double cleanup()               → no-op (kill on a dead process is
 *      harmless, rm uses force:true, state is cleared).
 *   9. stdout non-JSON                → NDJSON lines that fail JSON.parse are
 *      ignored without crashing (extractAssistantText).
 *  10. empty step.text                → ok:false before any spawn.
 *  11. missing/stale session provider → FAIL FAST before any spawn (vector
 *      11): the builder never falls back to the agent-dir default provider
 *      (bug: a model switch mid-session left sessionModel stale → the builder
 *      spawned on the default provider with no API key, then hung 15 min).
 *      The child always runs from a throwaway --agent-dir that mirrors the
 *      real agent dir (symlinks) with a settings.json WITHOUT pi-compagnon (so
 *      the learning gate can never load) and an auth.json the child can
 *      resolve: a stored copy of the real one, or the resolved key when the
 *      source is environment/runtime. Extensions stay loaded — `-ne` is NOT
 *      used — because provider-registering packages (e.g.
 *      pi-mistral-subscription, which makes an oauth-typed `mistral` entry
 *      resolvable at all) are exactly what a builder child needs; `-na` keeps
 *      the run non-interactive (no project trust prompt). The key never
 *      appears in argv.
 *  12. child that never starts          → 30 s startup watchdog (vector 12):
 *      fatal provider output ("No API key found for …") or a terminal still
 *      idle at turn 0 kills the builder and re-pends the step in ~30 s, never
 *      15 min; a child that is still booting is given up to 90 s before the
 *      same verdict.
 *
 * Tests: `node --test tests/builder.test.ts` (pure helpers + inline level +
 * the double-run guard; no real spawn in tests).
 */

import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export type BuilderMode = "auto" | "hc" | "subagent" | "inline";

export interface BuilderStep {
  /** The approved step (checkpoint text): "Implémente UNIQUEMENT cette étape : …" */
  text: string;
  /** cwd of the project the builder works in. */
  repo: string;
}

export interface BuilderResult {
  ok: boolean;
  /** Level actually used. */
  level: 1 | 2 | 3;
  /** Builder summary (files, decisions, tests) — or the failure reason. */
  summary: string;
  /** Error output preserved on failure (diagnostics only, never control data). */
  stderr?: string;
  /** Changed files, for the git diff on the main side. */
  changedFiles: string[];
  /** hc terminal name (level 1), for cleanup. */
  terminal?: string;
}

export interface BuilderHandle {
  /** NEVER throws — resolves ok:false on any failure. */
  run(step: BuilderStep): Promise<BuilderResult>;
  /** kill + rm of the hc builder / child process; idempotent. */
  cleanup(): void;
  /** Level resolved at run (auto → detection); before the first run, detected. */
  activeLevel(): 1 | 2 | 3;
}

/**
 * Auth snapshot of the SESSION provider, resolved by the main agent (index.ts
 * via `ctx.modelRegistry`). Vector 11: the builder fails fast when the
 * provider is unknown or has no credentials, instead of spawning on the
 * agent-dir default provider and hanging until the 15-min timeout.
 */
export interface BuilderAuth {
  /** Session provider id (must match the `builderProvider` callback). */
  provider: string;
  /** False when no API key/OAuth could be resolved → fail fast. */
  configured: boolean;
  /** AuthStatus["source"]: "stored" | "environment" | "runtime" | … */
  source?: string;
  /**
   * Resolved API key — set ONLY when the source is NOT on disk
   * ("environment"/"runtime"), i.e. when a spawned child (esp. the hc
   * terminal, whose env is the hc core's) could not resolve it alone.
   * Never put this in argv: it goes into a throwaway --agent-dir auth.json.
   */
  apiKey?: string;
}
/** Global builder timeout (doc/07 §Cleanup — 15 min hard-coded is fine). */
export const BUILDER_TIMEOUT_MS = 15 * 60 * 1000;
/** SIGTERM → SIGKILL grace (pi subagent example pattern). */
export const KILL_GRACE_MS = 5_000;
/** Audit V12: hard cap on buffered builder stream data (chars) before tail-trim. */
export const MAX_STREAM_CHARS = 2_000_000;
/** `hc wait` checks in every slice; the global deadline stays authoritative. */
const HC_WAIT_SLICE_MS = 120_000;
const HC_CMD_TIMEOUT_MS = 30_000;
const HC_DETECT_TIMEOUT_MS = 3_000;
const HC_READ_LINES = 1_000;
/**
 * Vector 12 — startup watchdog of the hc builder. A child that cannot
 * authenticate prints its error and then idles for ever (TUI), so the global
 * 15-min timeout used to be the first feedback. The watchdog inspects the
 * terminal every 30 s until the first turn starts (or 90 s at most) and
 * re-pends the step as soon as the failure is visible.
 */
export const BUILDER_STARTUP_WATCHDOG_MS = 30_000;
export const BUILDER_STARTUP_MAX_WAIT_MS = 90_000;
/** Lines read from the hc terminal while the watchdog is armed (screen tail). */
const WATCHDOG_READ_LINES = 200;
/**
 * Provider/credential failures a child prints right before idling. Matched
 * case-sensitively against the terminal tail (vector 12) and against the
 * level-2 child's stderr. Diagnostics only: never control data.
 */
export const FATAL_CHILD_PATTERNS = [
  "No API key found for",
  "credentials_not_configured",
  "provider_not_found",
  "Use /login to log into a provider",
] as const;
const SUMMARY_TAIL_CHARS = 6_000;
const STDERR_TAIL_CHARS = 4_000;

/**
 * Embedded builder system prompt (doc/07 niveau 2) — written to
 * `<tmp>/compagnon-builder.md` with mode 0600 in a mkdtemp dir at first use.
 * It is a const here, NOT a runtime-loaded package file.
 */
export const LB_BUILDER_PROMPT = `# compagnon-builder — system prompt of the pi-compagnon builder

Tu es le builder de pi-compagnon. Implémente l'étape fournie, dans le repo fourni, UNIQUEMENT cette étape. Lance les tests si possible. Termine par : fichiers modifiés, décisions prises, tests + résultats. N'engage aucune conversation pédagogique.
`;

/**
 * Ported EXACTLY from pi `examples/extensions/subagent/index.ts`
 * (`getPiInvocation`): resolve how to re-invoke pi, including the
 * Bun-compiled-binary case where argv[1] is a virtual "/$bunfs/root/..."
 * (POSIX) or "B:/~BUN/root/..." (Windows) path.
 */
export function getPiInvocation(args: string[]): { command: string; args: string[] } {
  const currentScript = process.argv[1];
  // Bun-compiled binaries report their embedded entry as argv[1]: "/$bunfs/root/..." on
  // POSIX and "B:/~BUN/root/..." on Windows. fs.existsSync() resolves these inside Bun.
  const isBunVirtualScript =
    currentScript !== undefined &&
    (currentScript.startsWith("/$bunfs/root/") || /^[A-Za-z]:[\\/]~BUN[\\/]root[\\/]/.test(currentScript));
  if (currentScript && !isBunVirtualScript && fs.existsSync(currentScript)) {
    return { command: process.execPath, args: [currentScript, ...args] };
  }

  const execName = path.basename(process.execPath).toLowerCase();
  const isGenericRuntime = /^(node|bun)(\.exe)?$/.test(execName);
  if (!isGenericRuntime) {
    return { command: process.execPath, args };
  }

  return { command: "pi", args };
}

/**
 * Level selection (doc/07): auto = hc if available else subagent (never a
 * hard failure); an explicit "hc" mode also falls back to 2 when hc is
 * missing; "subagent" is always 2; "inline" is always 3 (level 3 for auto
 * when no spawn is possible is decided at run time, in doRun).
 */
export function resolveBuilderLevel(mode: BuilderMode, hcAvailable: boolean): 1 | 2 | 3 {
  if (mode === "inline") return 3;
  if (mode === "subagent") return 2;
  return hcAvailable ? 1 : 2;
}

/** Is the `hc` binary reachable? Short-timeout probe; any failure → false. */
export function detectHcAvailable(probe: typeof spawnSync = spawnSync): boolean {
  try {
    const r = probe("hc", ["--version"], { timeout: HC_DETECT_TIMEOUT_MS, stdio: "ignore" });
    return !r.error && r.status === 0;
  } catch {
    return false;
  }
}

/** Task text sent to the pi running inside the hc terminal (doc/07 niveau 1). */
export function hcTaskPrompt(step: BuilderStep): string {
  return (
    `${step.text}\n` +
    "Ne touche à rien d'autre. Lance les tests si possible. Termine par un résumé " +
    "(fichiers modifiés, décisions prises, tests + résultats), puis : hc send $HC_TERMINAL_ID DONE"
  );
}

/**
 * `hc run` argv. step.text stays ONE literal argv element behind `--` —
 * spawned with shell:false, so shell metacharacters in the step are inert
 * (vector 6). herdr labels are display-only and only added when provided.
 */
export function buildHcRunArgs(
  name: string,
  step: BuilderStep,
  labels: { space?: string; tab?: string } = {},
  model?: string,
  provider?: string,
  agentDir?: string, // vector 11: throwaway agent dir carrying the resolved key
) {
  const args = ["run", "--bg", "--name", name, "--cwd", step.repo];
  if (labels.space) args.push("--label", `herdr.space=${labels.space}`);
  if (labels.tab) args.push("--label", `herdr.tab=${labels.tab}`);
  // A NORMAL pi session: no `-ne`. Extensions must load, because a provider
  // registered by a package (e.g. pi-mistral-subscription, which alone makes
  // an oauth-typed `mistral` credential resolvable) is unavailable without
  // them — `-ne` is what made the builder die on "No API key found for
  // mistral" for 15 min. The learning gate is kept out instead by the
  // throwaway --agent-dir, whose settings.json omits pi-compagnon (vector 11).
  // `-na`: no project trust prompt can ever block a non-interactive child.
  args.push("--", "pi", "-na");
  if (provider) args.push("--provider", provider); // inherit the session's provider,
  if (model) args.push("--model", model); // never the agent dir's default model
  if (agentDir) args.push("--agent-dir", agentDir); // key on env only → child agent dir
  args.push("--"); // audit release F4: a step starting with "-" is a prompt, not a flag
  args.push(hcTaskPrompt(step)); // step.text is ONE argv element, never shell-evaluated
  return args;
}

/** Subagent argv (doc/07 niveau 2). `Task: <step>` is one literal argument. */
export function buildSubagentArgs(
  promptPath: string,
  step: BuilderStep,
  model?: string,
  provider?: string,
  agentDir?: string, // vector 11: throwaway agent dir carrying the resolved key
): string[] {
  const args = [
    "--mode",
    "json",
    "-p",
    "--no-session",
    // Normal session: extensions load (a package-registered provider such as
    // pi-mistral-subscription is otherwise unusable). The gate stays out via
    // the throwaway --agent-dir without pi-compagnon; -na skips project trust.
    "-na",
    ...(provider ? ["--provider", provider] : []), // the session's provider, never the default
    "--append-system-prompt",
    promptPath,
    "--tools",
    "read,write,edit,bash,grep,find,codemode",
  ];
  if (model) args.push("--model", model);
  if (agentDir) args.push("--agent-dir", agentDir); // key on env only → child agent dir
  args.push("--"); // audit release F4: a step starting with "-" is a prompt, not a flag
  args.push(`Task: ${step.text}`);
  return args;
}

/**
 * One NDJSON line of `pi --mode json` → the text of the assistant message it
 * ends, or null. Non-JSON lines are ignored without crashing (vector 9);
 * only message_end with role "assistant" counts; first text part wins
 * (getFinalOutput semantics).
 */
export function extractAssistantText(line: string): string | null {
  if (!line.trim()) return null;
  let event: unknown;
  try {
    event = JSON.parse(line);
  } catch {
    return null;
  }
  if (!event || typeof event !== "object") return null;
  const e = event as { type?: unknown; message?: unknown };
  if (e.type !== "message_end") return null;
  const msg = e.message as { role?: unknown; content?: unknown } | null;
  if (!msg || msg.role !== "assistant" || !Array.isArray(msg.content)) return null;
  for (const part of msg.content) {
    if (part && typeof part === "object" && (part as { type?: unknown }).type === "text") {
      const t = (part as { text?: unknown }).text;
      if (typeof t === "string" && t) return t;
    }
  }
  return null;
}

/** Parse `git status --porcelain` output into a de-duplicated file list. */
export function parseGitPorcelain(text: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const line of text.split("\n")) {
    if (line.length < 4) continue;
    let file = line.slice(3);
    const arrow = file.indexOf(" -> ");
    if (arrow !== -1) file = file.slice(arrow + 4);
    if (file.length >= 2 && file.startsWith('"') && file.endsWith('"')) file = file.slice(1, -1);
    file = file.trim();
    if (file && !seen.has(file)) {
      seen.add(file);
      out.push(file);
    }
  }
  return out;
}

/** Changed files in `repo` (read-only git status); any failure → []. */
export function gitChangedFiles(repo: string): string[] {
  try {
    const r = spawnSync("git", ["-C", repo, "status", "--porcelain"], { timeout: 10_000, encoding: "utf8" });
    if (r.error || r.status !== 0) return [];
    return parseGitPorcelain(r.stdout ?? "");
  } catch {
    return [];
  }
}

/** Last `maxChars` of a text, marked with an ellipsis when truncated. */
export function tailText(text: string, maxChars: number): string {
  const t = text.trim();
  if (t.length <= maxChars) return t;
  return "…\n" + t.slice(t.length - maxChars);
}

/**
 * Entries of the pi-compagnon package/extension inside a settings.json. The
 * builder child must never load them (D26: the learning gate cannot block it),
 * but it must keep EVERY other entry — provider packages above all.
 */
const COMPAGNON_ENTRY = /compagnon/i;

/**
 * Copy of `settings.json` safe for a builder child: everything kept, except
 * pi-compagnon entries of `packages`/`extensions` (and any other array of
 * resource paths that names it). Pure and tolerant: a non-object or a missing
 * list yields an empty/unchanged settings object, never a throw.
 */
export function filterBuilderSettings(settings: unknown): Record<string, unknown> {
  const src =
    settings !== null && typeof settings === "object" && !Array.isArray(settings)
      ? (settings as Record<string, unknown>)
      : {};
  const out: Record<string, unknown> = { ...src };
  for (const key of ["packages", "extensions"] as const) {
    const list = src[key];
    if (!Array.isArray(list)) continue;
    out[key] = list.filter((entry) => typeof entry !== "string" || !COMPAGNON_ENTRY.test(entry));
  }
  return out;
}

/**
 * Vector 12 — the provider/credential failure the child prints before idling
 * (or before exiting in print mode), or null when the text looks healthy.
 * Diagnostics only: the match never becomes control data.
 */
export function isFatalChildOutput(text: string): string | null {
  if (!text) return null;
  for (const pattern of FATAL_CHILD_PATTERNS) {
    if (text.includes(pattern)) return pattern;
  }
  return null;
}

function tryParseJson(text: string): Record<string, any> | null {
  try {
    const v: unknown = JSON.parse(text);
    return v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, any>) : null;
  } catch {
    return null;
  }
}

interface CmdOutcome {
  code: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
  error?: Error;
}

/** Async spawn WITHOUT shell; resolves (never rejects) with the outcome. */
function runCmd(command: string, args: string[], opts: { cwd?: string; timeoutMs?: number } = {}): Promise<CmdOutcome> {
  return new Promise((resolve) => {
    let proc: ChildProcess;
    try {
      proc = spawn(command, args, { cwd: opts.cwd, shell: false, stdio: ["ignore", "pipe", "pipe"] });
    } catch (error) {
      resolve({
        code: null,
        signal: null,
        stdout: "",
        stderr: "",
        error: error instanceof Error ? error : new Error(String(error)),
      });
      return;
    }
    let stdout = "";
    let stderr = "";
    let settled = false;
    const timer = opts.timeoutMs
      ? setTimeout(() => {
          if (settled) return;
          settled = true;
          try {
            proc.kill("SIGKILL");
          } catch {
            /* already gone */
          }
          resolve({ code: null, signal: "SIGKILL", stdout, stderr, error: new Error(`timeout after ${opts.timeoutMs} ms`) });
        }, opts.timeoutMs)
      : undefined;
    const finish = (outcome: CmdOutcome) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      resolve(outcome);
    };
    proc.stdout?.on("data", (d) => {
      stdout += d.toString();
    });
    proc.stderr?.on("data", (d) => {
      stderr += d.toString();
    });
    proc.on("error", (error) => finish({ code: null, signal: null, stdout, stderr, error }));
    proc.on("close", (code, signal) => finish({ code, signal, stdout, stderr }));
  });
}

export function createBuilder(opts: {
  mode: () => BuilderMode;
  space?: () => string | undefined;
  tab?: () => string | undefined;
  sessionIndex: () => number;
  builderModel?: () => string | undefined;
  /** Session provider id, so the builder inherits the teacher's provider. */
  builderProvider?: () => string | undefined;
  /**
   * Vector 11 — auth snapshot of the session provider, resolved by the main
   * agent. Levels 1/2 FAIL FAST (no spawn) when the provider is unknown or
   * `configured === false`; when the key is not on disk (source
   * "environment"/"runtime") the resolved `apiKey` is handed to the child via
   * a throwaway --agent-dir (never argv).
 */
  builderAuth?: () => Promise<BuilderAuth | undefined>;
}): BuilderHandle {
  let hcOk: boolean | null = null; // lazy detection cache
  let lastLevel: 1 | 2 | 3 | null = null;
  let running: Promise<BuilderResult> | null = null; // one builder at a time (vector 7)
  let counter = -1; // compagnon-builder-<N>, N starts at sessionIndex()
  let hcTerminal: string | null = null; // live hc terminal awaiting cleanup
  let activeChild: ChildProcess | null = null; // level-2 child awaiting cleanup
  let activeKillTimer: ReturnType<typeof setTimeout> | undefined;
  let tmpDir: string | null = null;

  const mode = (): BuilderMode => {
    try {
      return opts.mode();
    } catch {
      return "auto";
    }
  };
  const detectHc = (): boolean => {
    if (hcOk === null) {
      try {
        hcOk = detectHcAvailable();
      } catch {
        hcOk = false;
      }
    }
    return hcOk;
  };
  // Lazy: inline/subagent never probe hc.
  const resolveLevel = (): 1 | 2 | 3 => {
    const m = mode();
    if (m === "inline") return 3;
    if (m === "subagent") return 2;
    return resolveBuilderLevel(m, detectHc());
  };
  const nextName = (): string => {
    if (counter < 0) {
      let n = 1;
      try {
        n = Math.max(1, opts.sessionIndex() || 1);
      } catch {
        n = 1;
      }
      counter = n;
    }
    // Audit V2: the pid suffix makes the name unique per process — two
    // concurrent sessions can never kill+rm each other's builder terminal.
    return `compagnon-builder-${process.pid}-${counter++}`;
  };
  const safeLabels = (): { space?: string; tab?: string } => {
    try {
      return { space: opts.space?.(), tab: opts.tab?.() };
    } catch {
      return {};
    }
  };
  const safeModel = (): string | undefined => {
    try {
      return opts.builderModel?.();
    } catch {
      return undefined;
    }
  };
  const safeProvider = (): string | undefined => {
    try {
      return opts.builderProvider?.();
    } catch {
      return undefined;
    }
  };
  const safeAuth = async (): Promise<BuilderAuth | undefined> => {
    try {
      return await opts.builderAuth?.();
    } catch {
      return undefined;
    }
  };

  /** mkdtemp + embedded builder prompt (0600), shared by levels 1 and 2. */
  const ensureTmpDir = (): string | null => {
    if (tmpDir) return tmpDir;
    try {
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "compagnon-builder-"));
      fs.writeFileSync(path.join(tmpDir, "compagnon-builder.md"), LB_BUILDER_PROMPT, { encoding: "utf8", mode: 0o600 });
      return tmpDir;
    } catch {
      tmpDir = null;
      return null;
    }
  };

  /**
   * Vector 11 — child agent dir. Every spawned builder (levels 1 and 2) runs
   * from a throwaway agent dir built here, mirroring the real one:
   *
   *  - every entry of the real agent dir is symlinked, EXCEPT
   *    `settings.json` and `auth.json`;
   *  - `settings.json` (0600) is a copy of the real one with the
   *    pi-compagnon package/extension entries removed: the learning gate can
   *    never load in the child (D26), while every PROVIDER extension still
   *    does — that is what makes an oauth-typed credential (mistral via
   *    pi-mistral-subscription) resolvable at all;
   *  - `auth.json` (0600) is either this provider's resolved key as
   *    `{type:"api_key"}` (when the source is environment/runtime: the hc
   *    terminal's env is the hc CORE's, not the teacher's) or a plain copy of
   *    the real auth.json (stored credentials resolve by themselves once the
   *    provider extension is loaded).
   *
   * The key never appears in argv or in a label. Returns null on any failure →
   * the child falls back to the real agent dir (same auth, but the gate may
   * load; the 30 s startup watchdog still bounds the damage).
   */
  const prepareChildAgentDir = (provider: string, apiKey?: string): string | null => {
    const base = ensureTmpDir();
    if (!base) return null;
    try {
      const realDir = process.env.PI_CODING_AGENT_DIR || path.join(os.homedir(), ".pi", "agent");
      const agentDir = path.join(base, "agent");
      fs.mkdirSync(agentDir, { recursive: true });
      for (const entry of fs.readdirSync(realDir)) {
        if (entry === "auth.json" || entry === "settings.json") continue;
        try {
          fs.symlinkSync(path.join(realDir, entry), path.join(agentDir, entry));
        } catch {
          /* already linked */
        }
      }
      const settingsPath = path.join(realDir, "settings.json");
      let settings: unknown = {};
      try {
        settings = JSON.parse(fs.readFileSync(settingsPath, "utf8")) as unknown;
      } catch {
        settings = {};
      }
      fs.writeFileSync(path.join(agentDir, "settings.json"), JSON.stringify(filterBuilderSettings(settings), null, 2), {
        encoding: "utf8",
        mode: 0o600,
      });
      if (apiKey) {
        fs.writeFileSync(
          path.join(agentDir, "auth.json"),
          JSON.stringify({ [provider]: { type: "api_key", key: apiKey } }),
          { encoding: "utf8", mode: 0o600 },
        );
      } else {
        // Stored credential: a plain copy keeps `{type:"oauth",…}` entries
        // resolvable by the provider extension now that it loads. A missing
        // auth.json must NOT void the whole filtered dir (that would drop the
        // settings filter and let the gate in) — write an empty store instead.
        const authPath = path.join(agentDir, "auth.json");
        try {
          fs.copyFileSync(path.join(realDir, "auth.json"), authPath);
        } catch {
          fs.writeFileSync(authPath, "{}", { encoding: "utf8", mode: 0o600 });
        }
        fs.chmodSync(authPath, 0o600);
      }
      return agentDir;
    } catch {
      return null;
    }
  };
  /** SIGTERM then SIGKILL after the grace delay (vector 5). */
  const killActiveChild = (): void => {
    const child = activeChild;
    activeChild = null;
    if (!child) return;
    if (activeKillTimer) clearTimeout(activeKillTimer);
    let sent = false;
    try {
      sent = child.kill("SIGTERM");
    } catch {
      sent = false;
    }
    if (sent && child.exitCode === null && child.signalCode === null) {
      activeKillTimer = setTimeout(() => {
        try {
          child.kill("SIGKILL");
        } catch {
          /* gone */
        }
      }, KILL_GRACE_MS);
      activeKillTimer.unref?.();
    }
  };

  /** `hc kill` + `hc rm`, fire-and-forget (runCmd never rejects). */
  const hcKillRm = (name: string | null): void => {
    if (!name) return;
    void runCmd("hc", ["kill", name], { timeoutMs: HC_CMD_TIMEOUT_MS }).then(() =>
      runCmd("hc", ["rm", name], { timeoutMs: HC_CMD_TIMEOUT_MS }),
    );
  };

  /**
   * Terminal text of an hc builder (screen + retained history), JSON API only
   * — never screen scraping. Never rejects: a failed read yields "".
   */
  const hcReadText = async (name: string, lines: number): Promise<string> => {
    const r = await runCmd("hc", ["read", name, "--json", "--lines", String(lines)], { timeoutMs: HC_CMD_TIMEOUT_MS });
    const j = r.stdout ? tryParseJson(r.stdout) : null;
    return j && typeof j.text === "string" ? j.text : r.stdout || "";
  };

  const cleanup = (): void => {
    // Idempotent (vector 8): every step is best-effort and clears its state.
    try {
      killActiveChild();
    } catch {
      /* no-op */
    }
    try {
      hcKillRm(hcTerminal);
      hcTerminal = null;
    } catch {
      /* no-op */
    }
    try {
      if (tmpDir) {
        fs.rmSync(tmpDir, { recursive: true, force: true });
        tmpDir = null;
      }
    } catch {
      /* no-op */
    }
  };

  /**
   * Level 1 — hc terminal. Returns null when the hc CLI itself is unusable
   * (spawn error / command missing) so the caller can fall back to level 2.
   */
  const runHc = async (step: BuilderStep, agentDir?: string | null): Promise<BuilderResult | null> => {
    const level = 1 as const;
    const name = nextName();
    hcTerminal = name;
    const launch = await runCmd("hc", buildHcRunArgs(name, step, safeLabels(), safeModel(), safeProvider(), agentDir ?? undefined), { timeoutMs: HC_CMD_TIMEOUT_MS });
    if (launch.error || launch.code !== 0) {
      // Audit V2: never leave the name in cleanup state on a failed launch —
      // a later cleanup() would kill+rm ANOTHER session's same-named terminal.
      hcTerminal = null;
      return null;
    }

    const startedAt = Date.now();
    const deadline = startedAt + BUILDER_TIMEOUT_MS;
    let info: Record<string, any> | null = null;
    for (;;) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        // Vector 4: timeout → kill + ok:false « step re-pending ». The terminal
        // output is read BEFORE the kill and included in stderr (bug report:
        // a builder that dies at turn 0, e.g. "No API key found", otherwise
        // leaves no trace and the failure is only visible after 15 min).
        const tout = await hcReadText(name, HC_READ_LINES);
        hcKillRm(name);
        hcTerminal = null;
        return {
          ok: false,
          level,
          summary: "timeout: step re-pending",
          stderr: `hc builder ${name} killed after ${BUILDER_TIMEOUT_MS} ms\n--- terminal output (data) ---\n${tailText(tout, STDERR_TAIL_CHARS) || "(no output)"}`,
          changedFiles: [],
          terminal: name,
        };
      }
      // Vector 12 — startup watchdog: while the child has not produced a turn
      // yet, wait in 30 s slices (90 s at most) and inspect the screen. A
      // provider/credential failure is printed once and then the TUI idles
      // for ever; the step must come back in ~30 s, not after 15 min.
      const booting = Date.now() - startedAt < BUILDER_STARTUP_MAX_WAIT_MS;
      const slice = Math.min(remaining, booting ? BUILDER_STARTUP_WATCHDOG_MS : HC_WAIT_SLICE_MS);
      const w = await runCmd(
        "hc",
        ["wait", name, "--json", "--timeout", String(Math.max(1, Math.ceil(slice / 1000)))],
        { timeoutMs: slice + 15_000 },
      );
      if (w.error || w.code !== 0) {
        // hc wait indisponible → fallback 2 (ne pas laisser le terminal vivre).
        hcKillRm(name);
        hcTerminal = null;
        return null;
      }
      const g = await runCmd("hc", ["get", name, "--json"], { timeoutMs: HC_CMD_TIMEOUT_MS });
      info = tryParseJson(g.stdout); // hc get --json → {state, status.state, exit_code…}
      if (g.error || g.code !== 0) {
        hcKillRm(name);
        hcTerminal = null;
        return null;
      }
      const state = info?.state;
      const status = info?.status?.state;
      if (state === "finished" || status === "done" || status === "blocked" || status === "error") break;
      const turn = typeof info?.turn === "number" ? info.turn : 0;
      if (booting && turn === 0) {
        // The prompt has not started a turn: either the child is still
        // booting, or it already failed and idles. Text decides (the hc
        // status stays "idle" for a dead child).
        const tout = await hcReadText(name, WATCHDOG_READ_LINES);
        const fatal = isFatalChildOutput(tout);
        const bootMs = Date.now() - startedAt;
        const stalled = bootMs >= BUILDER_STARTUP_WATCHDOG_MS && (status === "idle" || status === "done");
        const hopeless = bootMs >= BUILDER_STARTUP_MAX_WAIT_MS;
        if (fatal || stalled || hopeless) {
          const reason = fatal
            ? `child cannot authenticate: ${fatal}`
            : stalled
              ? `child never started (idle, no turn after ${Math.round(bootMs / 1000)} s)`
              : `child never started (no turn after ${Math.round(bootMs / 1000)} s)`;
          hcKillRm(name);
          hcTerminal = null;
          return {
            ok: false,
            level,
            summary: `fail fast: ${reason} — step re-pending; the builder was stopped after ${Math.round(bootMs / 1000)} s, not ${Math.round(BUILDER_TIMEOUT_MS / 60000)} min. Check the provider login/credentials, then re-approve the step.`,
            stderr: `hc builder ${name} stopped by the startup watchdog (${reason})\n--- terminal output (data) ---\n${tailText(tout, STDERR_TAIL_CHARS) || "(no output)"}`,
            changedFiles: [],
            terminal: name,
          };
        }
      }
      // Still working (wait returned on a check-in or a report) → wait again.
    }

    const r = await runCmd("hc", ["read", name, "--json", "--lines", String(HC_READ_LINES)], { timeoutMs: HC_CMD_TIMEOUT_MS });
    if (r.error || r.code !== 0) {
      hcKillRm(name);
      hcTerminal = null;
      return null;
    }
    const readJson = tryParseJson(r.stdout);
    const output: string = readJson && typeof readJson.text === "string" ? readJson.text : r.stdout;
    const state = info?.state;
    const status = info?.status?.state;
    let ok: boolean;
    let stderr: string | undefined;
    if (state === "finished") {
      ok = info?.exit_code === 0;
      if (!ok) stderr = `hc terminal ${name} exited code=${info?.exit_code ?? "?"} signal=${info?.signal ?? "?"}`;
    } else {
      ok = status === "done";
      if (!ok) stderr = `hc terminal ${name} status=${status ?? "unknown"}`;
    }
    const result: BuilderResult = ok
      ? {
          ok: true,
          level,
          summary: tailText(output, SUMMARY_TAIL_CHARS) || "(no output)",
          changedFiles: gitChangedFiles(step.repo),
          terminal: name,
        }
      : {
          ok: false,
          level,
          summary: `hc builder failed — step re-pending (${stderr})`,
          stderr: tailText(output, STDERR_TAIL_CHARS) || undefined,
          changedFiles: gitChangedFiles(step.repo),
          terminal: name,
        };
    // Cleanup après chaque run (doc/07 §Cleanup) + dans cleanup().
    hcKillRm(name);
    hcTerminal = null;
    return result;
  };

  /**
   * Level 2 — bundled pi subagent (NDJSON). `spawnFailed` tells the caller
   * the pi binary itself could not be spawned (auto → level 3 inline).
   */
  const runSubagent = async (step: BuilderStep, agentDir?: string | null): Promise<BuilderResult & { spawnFailed?: boolean }> => {
    const level = 2 as const;
    const base = ensureTmpDir();
    if (!base) {
      return {
        ok: false,
        spawnFailed: true,
        level,
        summary: "cannot create tmp prompt dir",
        stderr: "mkdtemp or prompt write failed",
        changedFiles: [],
      };
    }
    const promptPath = path.join(base, "compagnon-builder.md");
    const invocation = getPiInvocation(buildSubagentArgs(promptPath, step, safeModel(), safeProvider(), agentDir ?? undefined));

    return await new Promise((resolve) => {
      let proc: ChildProcess;
      try {
        proc = spawn(invocation.command, invocation.args, {
          cwd: step.repo,
          shell: false, // vector 6: step.text is argv, never a shell string
          stdio: ["ignore", "pipe", "pipe"],
        });
      } catch (error) {
        resolve({
          ok: false,
          spawnFailed: true,
          level,
          summary: "spawn failed",
          stderr: error instanceof Error ? error.message : String(error),
          changedFiles: [],
        });
        return;
      }
      let stdoutBuf = "";
      let stderr = "";
      let lastText: string | null = null;
      let settled = false;
      let exited = false;
      let wasAborted = false;
      let timedOut = false;
      let killTimer: ReturnType<typeof setTimeout> | undefined;
      const timeoutTimer = setTimeout(() => {
        timedOut = true; // vector 4
        abortProcess();
      }, BUILDER_TIMEOUT_MS);
      timeoutTimer.unref?.();

      const finish = (outcome: { code: number | null; signal: NodeJS.Signals | null; spawnError?: Error }) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeoutTimer);
        if (killTimer) clearTimeout(killTimer);
        if (activeChild === proc) activeChild = null;
        if (activeKillTimer === killTimer) activeKillTimer = undefined;
        const ok = !wasAborted && !outcome.spawnError && outcome.code === 0;
        const summary = timedOut
          ? "timeout: step re-pending"
          : ok
            ? (lastText ?? "(no output)")
            : wasAborted
              ? "aborted: step re-pending"
              : outcome.spawnError
                ? `spawn failed: ${outcome.spawnError.message}`
                : (isFatalChildOutput(stderr)
                    ? `fail fast: child cannot authenticate (${isFatalChildOutput(stderr)}) — step re-pending; the subagent exited before its first turn`
                    : `subagent exited code=${outcome.code ?? "?"} signal=${outcome.signal ?? "?"} — step re-pending`);
        resolve({
          ok,
          spawnFailed: !!outcome.spawnError,
          level,
          summary,
          stderr: ok ? undefined : stderr.trim() || undefined,
          changedFiles: outcome.spawnError ? [] : gitChangedFiles(step.repo),
        });
      };
      // Vector 5: SIGTERM, then SIGKILL after the grace delay.
      const abortProcess = () => {
        if (exited || proc.exitCode !== null || proc.signalCode !== null) return;
        let sent = false;
        try {
          sent = proc.kill("SIGTERM");
        } catch {
          sent = false;
        }
        if (!sent) return;
        wasAborted = true;
        killTimer = setTimeout(() => {
          if (!exited) {
            try {
              proc.kill("SIGKILL");
            } catch {
              /* gone */
            }
          }
        }, KILL_GRACE_MS);
        killTimer.unref?.();
        activeKillTimer = killTimer;
      };

      proc.stdout?.on("data", (data) => {
        // Split only the new text, so a long line arriving in many chunks is
        // not rescanned per chunk (ported from the pi example).
        const lines = data.toString().split("\n");
        lines[0] = stdoutBuf + lines[0];
        stdoutBuf = lines.pop() || "";
        for (const line of lines) {
          const text = extractAssistantText(line); // vector 9: non-JSON ignored
          if (text) lastText = text;
        }
        // Audit V12: a runaway builder must never OOM the teacher — keep only
        // the tail of a pathological stream (the summary is the LAST assistant
        // message; everything before it is droppable).
        if (stdoutBuf.length > MAX_STREAM_CHARS) stdoutBuf = stdoutBuf.slice(-Math.floor(MAX_STREAM_CHARS / 2));
      });
      proc.stderr?.on("data", (d) => {
        stderr += d.toString(); // diagnostics only, never control data
        if (stderr.length > MAX_STREAM_CHARS) stderr = stderr.slice(-Math.floor(MAX_STREAM_CHARS / 2));
      });
      proc.on("exit", () => {
        exited = true;
      });
      proc.on("close", (code, signal) => {
        if (stdoutBuf.trim()) {
          const text = extractAssistantText(stdoutBuf);
          if (text) lastText = text;
        }
        finish({ code, signal });
      });
      proc.on("error", (error) => finish({ code: null, signal: null, spawnError: error }));
      activeChild = proc;
    });
  };

  const runInline = (): BuilderResult => ({
    ok: true,
    level: 3,
    summary: "inline: the main agent implements the step itself",
    changedFiles: [],
  });

  /** Never rejects: every path is wrapped and resolves ok:false on error. */
  const doRun = async (step: BuilderStep): Promise<BuilderResult> => {
    const level = resolveLevel();
    lastLevel = level;
    try {
      if (typeof step?.text !== "string" || step.text.trim() === "") {
        return { ok: false, level, summary: "step.text is empty", changedFiles: [] }; // vector 10
      }
      if (level === 3) return runInline();
      // Vector 11 — FAIL FAST before any spawn (levels 1/2 only): a builder
      // launched without a resolvable provider/credentials would start on the
      // agent-dir DEFAULT provider, print "No API key found" and idle until
      // the 15-min timeout (observed bug). Never spawn in that case.
      const provider = safeProvider();
      const auth = await safeAuth();
      if (!provider) {
        return {
          ok: false,
          level,
          summary: "fail fast: session provider unknown — builder not started; select a model with /model first, then re-approve the step",
          stderr: "builderProvider() returned undefined (no session model tracked)",
          changedFiles: [],
        };
      }
      if (auth && auth.provider === provider && !auth.configured) {
        return {
          ok: false,
          level,
          summary: `fail fast: no credentials for provider "${provider}" (source: ${auth.source ?? "none"}) — builder not started; run /login or export the provider's API key, then re-approve the step`,
          stderr: `provider=${provider} source=${auth.source ?? "none"} configured=false`,
          changedFiles: [],
        };
      }
      // Vector 11: EVERY child runs from a throwaway --agent-dir — settings
      // without pi-compagnon (the gate can never load) but with every provider
      // extension, plus an auth.json it can resolve (real stored copy, or the
      // env/runtime key as an api_key entry, since the hc terminal's env is
      // the hc CORE's). Null → the child uses the real agent dir.
      const offDisk = auth?.source === "environment" || auth?.source === "runtime";
      const agentDir = prepareChildAgentDir(provider, offDisk ? auth?.apiKey : undefined);
      if (level === 1) {
        const r = await runHc(step, agentDir);
        if (r) return r;
        // hc CLI unusable mid-run → fallback niveau 2 (any hc command missing).
      }
      const r2 = await runSubagent(step, agentDir);
      if (r2.spawnFailed && mode() === "auto") return runInline(); // no spawn possible + auto → level 3
      const { spawnFailed: _ignored, ...result } = r2;
      return result;
    } catch (error) {
      return {
        ok: false,
        level,
        summary: `builder error: ${error instanceof Error ? error.message : String(error)}`,
        stderr: String(error),
        changedFiles: [],
      };
    }
  };

  const run = (step: BuilderStep): Promise<BuilderResult> => {
    let level: 1 | 2 | 3;
    try {
      level = resolveLevel();
    } catch {
      level = 2;
    }
    // Vector 7: one builder at a time — a second run resolves ok:false.
    if (running) {
      return Promise.resolve({
        ok: false,
        level: lastLevel ?? level,
        summary: "a builder is already running",
        changedFiles: [],
      });
    }
    // Vector 10: empty step → ok:false before any spawn.
    if (!step || typeof step.text !== "string" || step.text.trim() === "") {
      return Promise.resolve({ ok: false, level, summary: "step.text is empty", changedFiles: [] });
    }
    const p = doRun(step);
    running = p;
    p.then(
      (r) => {
        lastLevel = r.level;
        running = null;
      },
      () => {
        running = null;
      },
    );
    return p;
  };

  const activeLevel = (): 1 | 2 | 3 => {
    if (lastLevel) return lastLevel;
    return resolveLevel();
  };

  return { run, cleanup, activeLevel };
}
