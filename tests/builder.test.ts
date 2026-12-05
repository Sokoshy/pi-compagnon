/**
 * Builder adapter — pure helpers + inline level + run guards.
 * `createBuilder` is exercised in mode "inline" only: that path spawns NOTHING
 * (level 3 is the main agent itself), so the suite stays hermetic — the
 * hc/subagent spawns are never executed here.
 * Run: `node --test tests/builder.test.ts`
 */

import { after, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { spawnSync } from "node:child_process";

import {
  BUILDER_STARTUP_MAX_WAIT_MS,
  BUILDER_STARTUP_WATCHDOG_MS,
  BUILDER_TIMEOUT_MS,
  FATAL_CHILD_PATTERNS,
  KILL_GRACE_MS,
  LB_BUILDER_PROMPT,
  buildChildAgentDir,
  buildHcRunArgs,
  buildSubagentArgs,
  createBuilder,
  detectHcAvailable,
  extractAssistantText,
  filterBuilderSettings,
  getPiInvocation,
  isCompagnonEntry,
  hcTaskPrompt,
  isFatalChildOutput,
  parseGitPorcelain,
  resolveBuilderLevel,
  startupWatchdogVerdict,
  tailText,
} from "../extensions/builder.ts";
import type { BuilderStep } from "../extensions/builder.ts";

const STEP: BuilderStep = { text: "Implémente UNIQUEMENT cette étape : ajoute foo.ts", repo: "/tmp/proj" };
const HOSTILE: BuilderStep = { text: "Implémente UNIQUEMENT cette étape : x ; rm -rf / #", repo: "/tmp/proj" };

// ---------------------------------------------------------------------------
// Level selection
// ---------------------------------------------------------------------------

test("resolveBuilderLevel: auto = hc si dispo, sinon 2 — jamais d'échec sec", () => {
  assert.equal(resolveBuilderLevel("auto", true), 1);
  assert.equal(resolveBuilderLevel("auto", false), 2);
  assert.equal(resolveBuilderLevel("hc", true), 1);
  assert.equal(resolveBuilderLevel("hc", false), 2);
  assert.equal(resolveBuilderLevel("subagent", true), 2);
  assert.equal(resolveBuilderLevel("subagent", false), 2);
  assert.equal(resolveBuilderLevel("inline", true), 3);
  assert.equal(resolveBuilderLevel("inline", false), 3);
});

test("detectHcAvailable: probe ok → true ; erreur / status≠0 / throw → false", () => {
  const okProbe = (() => ({ status: 0, error: undefined })) as unknown as typeof spawnSync;
  const koProbe = (() => ({ status: 1, error: undefined })) as unknown as typeof spawnSync;
  const errProbe = (() => {
    throw new Error("ENOENT");
  }) as unknown as typeof spawnSync;
  const enoentProbe = (() => ({ status: null, error: new Error("ENOENT") })) as unknown as typeof spawnSync;
  assert.equal(detectHcAvailable(okProbe), true);
  assert.equal(detectHcAvailable(koProbe), false);
  assert.equal(detectHcAvailable(errProbe), false);
  assert.equal(detectHcAvailable(enoentProbe), false);
});

// ---------------------------------------------------------------------------
// getPiInvocation — port exact de l'exemple pi (binaire Bun)
// ---------------------------------------------------------------------------

const ARGV_DESC = Object.getOwnPropertyDescriptor(process, "argv");
const EXEC_DESC = Object.getOwnPropertyDescriptor(process, "execPath");
const ORIG_ARGV1 = process.argv[1];
const ORIG_EXECPATH = process.execPath;
after(() => {
  if (ARGV_DESC) Object.defineProperty(process, "argv", ARGV_DESC);
  else if (ORIG_ARGV1 === undefined) delete (process as any).argv;
  else process.argv[1] = ORIG_ARGV1;
  if (EXEC_DESC) Object.defineProperty(process, "execPath", EXEC_DESC);
  else Object.defineProperty(process, "execPath", { value: ORIG_EXECPATH, configurable: true, writable: true });
});

function withInvocation(argv1: string | undefined, execPath: string, fn: () => void): void {
  const argv = [...process.argv];
  argv[1] = argv1 as string;
  Object.defineProperty(process, "argv", { value: argv, configurable: true, writable: true });
  Object.defineProperty(process, "execPath", { value: execPath, configurable: true, writable: true });
  try {
    fn();
  } finally {
    Object.defineProperty(process, "argv", { value: [...process.argv.slice(0, 1), ORIG_ARGV1], configurable: true, writable: true });
    Object.defineProperty(process, "execPath", { value: ORIG_EXECPATH, configurable: true, writable: true });
  }
}

test("getPiInvocation: script réel → execPath + [script, ...args]", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "compagnon-inv-"));
  after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const script = path.join(tmp, "pi.js");
  fs.writeFileSync(script, "// x\n");
  withInvocation(script, "/usr/bin/node", () => {
    assert.deepEqual(getPiInvocation(["--mode", "json"]), {
      command: "/usr/bin/node",
      args: [script, "--mode", "json"],
    });
  });
});

test("getPiInvocation: binaire compilé Bun POSIX (/$bunfs/root/…) → runtime générique → \"pi\"", () => {
  withInvocation("/$bunfs/root/pi", "/usr/bin/node", () => {
    assert.deepEqual(getPiInvocation(["-p"]), { command: "pi", args: ["-p"] });
  });
});

test("getPiInvocation: binaire compilé Bun Windows (B:/~BUN/root/…) → \"pi\"", () => {
  withInvocation("B:/~BUN/root/pi.exe", "/c/node.exe", () => {
    assert.deepEqual(getPiInvocation(["-p"]), { command: "pi", args: ["-p"] });
  });
  withInvocation("c:\\~BUN\\root\\pi.exe", "/c/Node.EXE", () => {
    assert.deepEqual(getPiInvocation([]), { command: "pi", args: [] });
  });
});

test("getPiInvocation: execPath non générique (binaire pi embarqué) → execPath sans script", () => {
  withInvocation(undefined, "/usr/local/bin/pi", () => {
    assert.deepEqual(getPiInvocation(["--version"]), { command: "/usr/local/bin/pi", args: ["--version"] });
  });
});

// ---------------------------------------------------------------------------
// Construction des argv (injection → argument littéral)
// ---------------------------------------------------------------------------

test("hcTaskPrompt: step.text en tête + consignes de fin doc/07", () => {
  const p = hcTaskPrompt(STEP);
  assert.ok(p.startsWith(STEP.text));
  assert.match(p, /résumé/);
  assert.match(p, /hc send \$HC_TERMINAL_ID DONE/);
});

test("buildHcRunArgs: structure, labels herdr optionnels, `--` avant pi, step littéral", () => {
  const args = buildHcRunArgs("compagnon-builder-3", HOSTILE, { space: "sp1", tab: "tb1" });
  assert.deepEqual(args.slice(0, 5), ["run", "--bg", "--name", "compagnon-builder-3", "--cwd"]);
  assert.equal(args[5], "/tmp/proj");
  assert.deepEqual(args.slice(6, 10), ["--label", "herdr.space=sp1", "--label", "herdr.tab=tb1"]);
  const dd = args.indexOf("--");
  assert.ok(dd > 0, "`--` présent avant le programme");
  assert.equal(args[dd + 1], "pi");
  assert.equal(args[dd + 2], "-na"); // session pi normale ; -na coupe le prompt de confiance
  assert.ok(!args.includes("-ne"), "`-ne` couperait les packages providers (bug mistral)")
  assert.equal(args[dd + 3], "--"); // fin d'options avant le prompt
  // Le texte hostile est UN seul élément argv, jamais éclaté ni shell-évalué.
  assert.equal(args[dd + 4], hcTaskPrompt(HOSTILE));
  assert.ok(args[dd + 4].includes("; rm -rf /"));
  assert.ok(!args.some((a) => a === "sh" || a === "-c" || a === "bash"));
  // Sans labels → pas de --label.
  const noLabels = buildHcRunArgs("compagnon-builder-4", STEP);
  assert.ok(!noLabels.includes("--label"));
});

test("buildSubagentArgs: ordre des flags doc/07, --model optionnel, Task: littéral en dernier", () => {
  const withModel = buildSubagentArgs("/tmp/x/compagnon-builder.md", HOSTILE, "openai/gpt-x");
  assert.deepEqual(withModel.slice(0, 9), [
    "--mode",
    "json",
    "-p",
    "--no-session",
    "-na",
    "--append-system-prompt",
    "/tmp/x/compagnon-builder.md",
    "--tools",
    "read,write,edit,bash,grep,find,codemode",
  ]);
  assert.deepEqual(withModel.slice(9, 11), ["--model", "openai/gpt-x"]);
  const withProv = buildSubagentArgs("/tmp/x/compagnon-builder.md", STEP, "m1", "prov1");
  assert.ok(withProv.includes("--provider") && withProv.includes("prov1")); // session provider inherited
  assert.equal(withModel[withModel.length - 1], `Task: ${HOSTILE.text}`);
  assert.ok(withModel[withModel.length - 1].includes("; rm -rf /")); // littéral
  const noModel = buildSubagentArgs("/tmp/x/compagnon-builder.md", STEP);
  assert.ok(!noModel.includes("--model"));
  assert.equal(noModel[noModel.length - 1], `Task: ${STEP.text}`);
});

// ---------------------------------------------------------------------------
// Provider + credentials (fail fast, --agent-dir)
// Watchdog de démarrage (30 s)
// ---------------------------------------------------------------------------

test("buildHcRunArgs: agentDir optionnel → --agent-dir après provider/model, avant le `--` final", () => {
  const args = buildHcRunArgs("b-1", STEP, {}, "m1", "prov1", "/tmp/agentdir");
  const piAt = args.indexOf("pi");
  assert.deepEqual(args.slice(piAt + 2, piAt + 8), ["--provider", "prov1", "--model", "m1", "--agent-dir", "/tmp/agentdir"]);
  const lastDash = args.lastIndexOf("--");
  assert.ok(args.indexOf("--agent-dir") < lastDash, "--agent-dir reste une option pi, pas le prompt");
  const noDir = buildHcRunArgs("b-2", STEP, {}, "m1", "prov1");
  assert.ok(!noDir.includes("--agent-dir"));
});

test("buildSubagentArgs: agentDir optionnel → --agent-dir après --model, avant le `--` final", () => {
  const a = buildSubagentArgs("/tmp/x/p.md", STEP, "m1", "prov1", "/tmp/agentdir");
  assert.deepEqual(a.slice(a.indexOf("--provider"), a.indexOf("--provider") + 2), ["--provider", "prov1"]);
  assert.equal(a[a.indexOf("--model") + 1], "m1");
  assert.ok(a.includes("--agent-dir") && a[a.indexOf("--agent-dir") + 1] === "/tmp/agentdir");
  assert.ok(a.indexOf("--agent-dir") < a.lastIndexOf("--"));
  const noDir = buildSubagentArgs("/tmp/x/p.md", STEP, "m1", "prov1");
  assert.ok(!noDir.includes("--agent-dir"));
});

test("filterBuilderSettings: retire pi-compagnon, garde tous les autres packages", () => {
  const settings = {
    packages: [
      "npm:@ff-labs/pi-fff@0.11.0",
      "git:github.com/Sokoshy/pi-mistral-subscription",
      "git:github.com/Sokoshy/pi-compagnon",
    ],
    extensions: ["-extensions/omarchy/extensions/backdrop.ts", "./extensions/pi-compagnon"],
    defaultProvider: "mistral",
    defaultModel: "deepseek-v4-1-flash-1017",
  };
  const out = filterBuilderSettings(settings);
  assert.deepEqual(out.packages, ["npm:@ff-labs/pi-fff@0.11.0", "git:github.com/Sokoshy/pi-mistral-subscription"]);
  assert.deepEqual(out.extensions, ["-extensions/omarchy/extensions/backdrop.ts"]);
  // Le reste de la config du teacher est conservé tel quel.
  assert.equal(out.defaultProvider, "mistral");
  assert.equal(out.defaultModel, "deepseek-v4-1-flash-1017");
  assert.equal(settings.packages.length, 3, "l'entrée n'est pas mutée");
});

test("filterBuilderSettings: tolérant (non-objet, listes absentes ou non-tableaux) — jamais de throw", () => {
  assert.deepEqual(filterBuilderSettings(undefined), {});
  assert.deepEqual(filterBuilderSettings(null), {});
  assert.deepEqual(filterBuilderSettings("nope"), {});
  assert.deepEqual(filterBuilderSettings([1, 2]), {});
  assert.deepEqual(filterBuilderSettings({ packages: "git:x" }), { packages: "git:x" });
  // Forme objet : `source`/`path` portent le nom, le reste est conservé.
  assert.deepEqual(filterBuilderSettings({ packages: [42, { source: "pi-compagnon", scope: "user" }] }), {
    packages: [42],
  });
});

test("isCompagnonEntry: chaîne, forme objet (source/path), et tout le reste conservé", () => {
  assert.equal(isCompagnonEntry("git:github.com/Sokoshy/pi-compagnon"), true);
  assert.equal(isCompagnonEntry("./extensions/pi-compagnon"), true);
  assert.equal(isCompagnonEntry({ source: "git:github.com/Sokoshy/pi-compagnon" }), true);
  assert.equal(isCompagnonEntry({ path: "/home/me/pi-compagnon" }), true);
  assert.equal(isCompagnonEntry("git:github.com/Sokoshy/pi-mistral-subscription"), false);
  assert.equal(isCompagnonEntry({ source: "npm:pi-todo" }), false);
  assert.equal(isCompagnonEntry({ source: 42 }), false);
  assert.equal(isCompagnonEntry(null), false);
  assert.equal(isCompagnonEntry(42), false);
});

test("isFatalChildOutput: reconnaît la sortie provider fatale, ignore un child sain", () => {
  const dead = "Error: No API key found for mistral.\n\nUse /login to log into a provider via OAuth or API key.";
  assert.equal(isFatalChildOutput(dead), "No API key found for");
  assert.equal(isFatalChildOutput('{"status":"not_ready","reason":"credentials_not_configured"}'), "credentials_not_configured");
  assert.equal(isFatalChildOutput("provider_not_found"), "provider_not_found");
  assert.equal(isFatalChildOutput(""), null);
  assert.equal(isFatalChildOutput("Implémente UNIQUEMENT cette étape : ajoute foo.ts"), null);
  assert.ok(FATAL_CHILD_PATTERNS.length > 0);
});

test("startupWatchdogVerdict: fatal immédiat, démarrage lent toléré jusqu'à 90 s", () => {
  // Un enfant qui imprime l'erreur provider est arrêté dès le premier contrôle.
  assert.equal(startupWatchdogVerdict(2_000, "No API key found for"), "child cannot authenticate: No API key found for");
  // Toujours en train de démarrer : on attend.
  assert.equal(startupWatchdogVerdict(1_000, null), null);
  assert.equal(startupWatchdogVerdict(BUILDER_STARTUP_WATCHDOG_MS - 1, null), null);
  // 30 s de veille ne suffisent pas à conclure (un boot lent reste possible).
  assert.equal(startupWatchdogVerdict(BUILDER_STARTUP_WATCHDOG_MS, null), null);
  // Au-delà de la borne haute : plus aucun tour, on re-pend.
  assert.match(startupWatchdogVerdict(BUILDER_STARTUP_MAX_WAIT_MS, null) ?? "", /child never started \(no turn after 90 s\)/);
  // La sortie fatale gagne toujours sur l'attente.
  assert.match(startupWatchdogVerdict(BUILDER_STARTUP_MAX_WAIT_MS, "provider_not_found") ?? "", /cannot authenticate/);
});

test("buildChildAgentDir: miroir par symlinks, settings filtré, auth copié ou injecté", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "compagnon-test-"));
  const real = path.join(root, "real");
  const child = path.join(root, "child");
  fs.mkdirSync(path.join(real, "sessions"), { recursive: true });
  fs.mkdirSync(path.join(real, "agents"), { recursive: true });
  fs.mkdirSync(child, { recursive: true });
  fs.writeFileSync(
    path.join(real, "settings.json"),
    JSON.stringify({
      packages: ["git:github.com/Sokoshy/pi-mistral-subscription", "git:github.com/Sokoshy/pi-compagnon"],
      extensions: ["-extensions/omarchy/backdrop.ts", "./extensions/pi-compagnon"],
      defaultProvider: "mistral",
    }),
  );
  const stored = { mistral: { type: "oauth", access: "sk-stored", refresh: "r", expires: 1 } };
  fs.writeFileSync(path.join(real, "auth.json"), JSON.stringify(stored));
  fs.writeFileSync(path.join(real, "notes.txt"), "keep me");

  // Credential stocké : auth.json copié tel quel.
  buildChildAgentDir(child, real, "mistral");
  const settings = JSON.parse(fs.readFileSync(path.join(child, "settings.json"), "utf8"));
  assert.deepEqual(settings.packages, ["git:github.com/Sokoshy/pi-mistral-subscription"]);
  assert.deepEqual(settings.extensions, ["-extensions/omarchy/backdrop.ts"]);
  assert.equal(settings.defaultProvider, "mistral");
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(child, "auth.json"), "utf8")), stored);
  assert.equal(fs.statSync(path.join(child, "auth.json")).mode & 0o777, 0o600);
  assert.equal(fs.statSync(path.join(child, "settings.json")).mode & 0o777, 0o600);
  // Les sessions ne sont jamais partagées avec le teacher (picker propre).
  assert.equal(fs.existsSync(path.join(child, "sessions")), false);
  // Le reste du vrai agent dir est visible par symlink.
  assert.equal(fs.lstatSync(path.join(child, "agents")).isSymbolicLink(), true);
  assert.equal(fs.readFileSync(path.join(child, "notes.txt"), "utf8"), "keep me");

  // Clé d'environnement : injectée en api_key, jamais recopiée telle quelle.
  const child2 = path.join(root, "child2");
  fs.mkdirSync(child2);
  buildChildAgentDir(child2, real, "mistral", "sk-env");
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(child2, "auth.json"), "utf8")), {
    mistral: { type: "api_key", key: "sk-env" },
  });
  assert.equal(fs.statSync(path.join(child2, "auth.json")).mode & 0o777, 0o600);

  // auth.json absent côté teacher : store vide, jamais d'échec (le filtre settings doit survivre).
  const real2 = path.join(root, "real2");
  fs.mkdirSync(real2);
  fs.writeFileSync(path.join(real2, "settings.json"), JSON.stringify({ packages: ["git:github.com/Sokoshy/pi-compagnon"] }));
  const child3 = path.join(root, "child3");
  fs.mkdirSync(child3);
  buildChildAgentDir(child3, real2, "mistral");
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(child3, "auth.json"), "utf8")), {});
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(child3, "settings.json"), "utf8")).packages, []);

  fs.rmSync(root, { recursive: true, force: true });
});

test("watchdog: la tranche d'attente est de 30 s avant le premier tour, 90 s max de veille", () => {
  assert.equal(BUILDER_STARTUP_WATCHDOG_MS, 30_000);
  assert.ok(BUILDER_STARTUP_MAX_WAIT_MS >= BUILDER_STARTUP_WATCHDOG_MS);
  assert.ok(BUILDER_STARTUP_MAX_WAIT_MS < BUILDER_TIMEOUT_MS, "le watchdog doit couper bien avant les 15 min");
});

test("vecteur 11: provider inconnu → fail fast ok:false, AUCUN spawn (mode subagent)", async () => {
  const h = createBuilder({
    mode: () => "subagent", // niveau 2, mais le fail fast coupe avant tout spawn
    sessionIndex: () => 1,
    builderProvider: () => undefined,
    builderAuth: async () => undefined,
  });
  const r = await h.run(STEP);
  assert.equal(r.ok, false);
  assert.equal(r.level, 2);
  assert.match(r.summary, /fail fast: session provider unknown/);
  assert.match(r.stderr ?? "", /builderProvider\(\) returned undefined/);
  h.cleanup();
});

test("vecteur 11: provider sans credentials → fail fast avec provider+source, aucun spawn", async () => {
  const h = createBuilder({
    mode: () => "subagent",
    sessionIndex: () => 1,
    builderProvider: () => "mistral",
    builderAuth: async () => ({ provider: "mistral", configured: false, source: "none" }),
  });
  const r = await h.run(STEP);
  assert.equal(r.ok, false);
  assert.match(r.summary, /no credentials for provider "mistral" \(source: none\)/);
  assert.match(r.stderr ?? "", /provider=mistral source=none configured=false/);
  h.cleanup();
});

test("vecteur 11: builderAuth qui throw → safeAuth dégrade en undefined, pas de crash", async () => {
  // Niveau 3 inline: le check auth n'a même pas lieu (pas de spawn).
  let called = 0;
  const h = createBuilder({
    mode: () => "inline",
    sessionIndex: () => 1,
    builderProvider: () => undefined,
    builderAuth: async () => {
      called++;
      throw new Error("boom");
    },
  });
  const r = await h.run(STEP);
  assert.equal(r.ok, true);
  assert.equal(r.level, 3);
  assert.equal(called, 0); // inline = aucun check auth, aucun spawn
  h.cleanup();
});

// ---------------------------------------------------------------------------
// NDJSON + divers
// ---------------------------------------------------------------------------

test("extractAssistantText: message_end assistant → texte ; le reste → null sans crash", () => {
  const line = JSON.stringify({
    type: "message_end",
    message: { role: "assistant", content: [{ type: "text", text: "résumé: 3 fichiers" }, { type: "text", text: "second" }] },
  });
  assert.equal(extractAssistantText(line), "résumé: 3 fichiers"); // premier bloc texte
  assert.equal(extractAssistantText("pas du json {"), null);
  assert.equal(extractAssistantText(""), null);
  assert.equal(extractAssistantText("   "), null);
  assert.equal(extractAssistantText(JSON.stringify({ type: "tool_call", message: { role: "assistant" } })), null);
  assert.equal(
    extractAssistantText(JSON.stringify({ type: "message_end", message: { role: "user", content: [{ type: "text", text: "q" }] } })),
    null,
  );
  assert.equal(
    extractAssistantText(JSON.stringify({ type: "message_end", message: { role: "assistant", content: [{ type: "thinking", text: "t" }] } })),
    null,
  );
  assert.equal(extractAssistantText(JSON.stringify([1, 2])), null);
});

test("parseGitPorcelain: statuts, renames, guillemets, dédoublonnage", () => {
  const out = parseGitPorcelain(' M src/a.ts\n?? new.txt\nR  old.ts -> new.ts\n?? "file with space.txt"\n M src/a.ts\n');
  assert.deepEqual(out, ["src/a.ts", "new.txt", "new.ts", "file with space.txt"]);
  assert.deepEqual(parseGitPorcelain(""), []);
});

test("tailText: inchangé sous la limite, tronqué avec … sinon", () => {
  assert.equal(tailText("abc", 10), "abc");
  const long = "x".repeat(100);
  const t = tailText(long, 10);
  assert.ok(t.startsWith("…\n"));
  assert.equal(t.length, 2 + 10);
});

test("constantes: timeout 15 min, grâce SIGKILL 5 s, prompt embarqué conforme doc/07", () => {
  assert.equal(BUILDER_TIMEOUT_MS, 15 * 60 * 1000);
  assert.equal(KILL_GRACE_MS, 5_000);
  assert.match(LB_BUILDER_PROMPT, /UNIQUEMENT cette étape/);
  assert.match(LB_BUILDER_PROMPT, /fichiers modifiés, décisions prises, tests \+ résultats/);
  assert.match(LB_BUILDER_PROMPT, /N'engage aucune conversation pédagogique/);
});

// ---------------------------------------------------------------------------
// createBuilder — mode inline UNIQUEMENT (aucun spawn réel dans les tests)
// ---------------------------------------------------------------------------

test("inline: activeLevel 3, run ok level 3, jamais de throw", async () => {
  const h = createBuilder({ mode: () => "inline", sessionIndex: () => 7 });
  assert.equal(h.activeLevel(), 3);
  const r = await h.run(STEP);
  assert.equal(r.ok, true);
  assert.equal(r.level, 3);
  assert.match(r.summary, /inline: the main agent implements the step itself/);
  assert.deepEqual(r.changedFiles, []);
  assert.equal(h.activeLevel(), 3);
  h.cleanup();
});

test("vecteur 7: double run → ok:false « a builder is already running »", async () => {
  const h = createBuilder({ mode: () => "inline", sessionIndex: () => 1 });
  const p1 = h.run(STEP);
  const p2 = h.run(STEP); // synchrone : le garde doit être posé avant le 1er await
  const [r1, r2] = await Promise.all([p1, p2]);
  assert.equal(r1.ok, true);
  assert.equal(r2.ok, false);
  assert.match(r2.summary, /a builder is already running/);
  // Après résolution, un nouveau run repasse.
  const r3 = await h.run(STEP);
  assert.equal(r3.ok, true);
  h.cleanup();
});

test("vecteur 10: step.text vide → ok:false sans spawn ; vecteur 8: cleanup() double → no-op", async () => {
  const h = createBuilder({ mode: () => "inline", sessionIndex: () => 1 });
  const r = await h.run({ text: "   ", repo: "/tmp/proj" });
  assert.equal(r.ok, false);
  assert.match(r.summary, /step\.text is empty/);
  const rNull = await h.run(null as unknown as BuilderStep);
  assert.equal(rNull.ok, false);
  h.cleanup();
  h.cleanup(); // idempotent
  assert.equal(h.activeLevel(), 3);
});

test("run() ne throw jamais, même avec des opts hostiles (mode qui throw → auto, step null)", async () => {
  const h = createBuilder({
    mode: () => {
      throw new Error("boom");
    },
    sessionIndex: () => 1,
  });
  const r = await h.run(null as unknown as BuilderStep);
  assert.equal(r.ok, false); // résolu, pas levé
  h.cleanup();
});
