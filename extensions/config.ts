/**
 * Global settings persistence for pi-compagnon — a pure module.
 *
 * Owns `~/.compagnon/pi/config.json`: defaults, tolerant load, atomic save.
 * Shared by the gate, the dial and the mode commands (tasks/decisions.md D13).
 *
 * Harness isolation: global state lives in a per-harness directory
 * (`~/.compagnon/pi/` for pi, `~/.compagnon/opencode/` for OpenCode) so two
 * harnesses never fight over one deck. The project `.compagnon/` stays
 * shared: same learner, one harness at a time. `migrateLegacyGlobalDir()`
 * copies `config.json`/`deck.json`/`concepts.json` once from the legacy
 * `~/.compagnon/` (never deleted, marker file `.migrated-pi`).
 *
 * Contract: README §Configuration, doc/03 §Deux emplacements,
 * doc/05-DIAL-ET-GATE.md (defaults), doc/06 (dashboard port).
 * Constraints (doc/09): pure — `node:*` built-ins only, no pi/TypeBox import,
 * and never throws: learning must never prevent a coding session from starting.
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/** `~/.compagnon/` global directory name (cross-project state). */
export const LEARN_BUILD_DIR_NAME = ".compagnon";
/**
 * Per-harness sub-directory inside the global directory: pi owns `pi/`
 * (`~/.compagnon/pi/`), OpenCode owns `opencode/`. Isolates the shared legacy
 * root so two harnesses never write the same files.
 */
export const HOST_DIR_NAME = "pi";
/** Settings file inside the host directory. */
export const CONFIG_FILE_NAME = "config.json";
/** Marker written into the legacy `~/.compagnon/` once migration has run. */
export const MIGRATION_MARKER_NAME = ".migrated-pi";
/** State files copied by the one-time legacy migration (host dir names). */
const MIGRATABLE_FILE_NAMES = ["config.json", "deck.json", "concepts.json"] as const;

export type CompagnonGate = "on" | "off";
export type CompagnonMode = "sidecar" | "inline" | "light" | "off";
export type CompagnonBuilder = "auto" | "hc" | "subagent";

export interface CompagnonDashboardConfig {
  /** Open the system browser once per session at startup (default FALSE: the
   *  server starts with the session, the browser only via /compagnon dashboard open).
   *  Toggle: /compagnon dashboard auto-open on|off. */
  autoOpen: boolean;
  port: number;
}

export interface CompagnonConfig {
  /** Autonomy dial, 0-5 (doc/05). */
  level: number;
  /** Approval gate: read-only by default, writes blocked when armed. */
  gate: CompagnonGate;
  /** Where teaching happens: sidecar chat, inline, light, off. */
  mode: CompagnonMode;
  /** Who runs implementation steps. */
  builder: CompagnonBuilder;
  /** Local dashboard behaviour. */
  dashboard: CompagnonDashboardConfig;
}

export const LEVEL_MIN = 0;
export const LEVEL_MAX = 5;
export const DEFAULT_LEVEL = 1;
export const DEFAULT_PORT = 4747;

const GATES: readonly CompagnonGate[] = ["on", "off"];
const MODES: readonly CompagnonMode[] = ["sidecar", "inline", "light", "off"];
const BUILDERS: readonly CompagnonBuilder[] = ["auto", "hc", "subagent"];

/**
 * User home directory: `process.env.HOME` first on POSIX. Node's
 * `os.homedir()` follows a live `$HOME`, but Bun resolves it once at startup,
 * so the explicit read keeps the tests (and `HOME=` overrides) working on
 * both runtimes.
 */
function homeDir(): string {
  if (process.platform !== "win32") {
    const envHome = process.env.HOME;
    if (typeof envHome === "string" && envHome.trim() !== "") return envHome;
  }
  return os.homedir();
}

/** `~/.compagnon/pi` — pi's global directory (dirname only; may not exist yet). */
export function compagnonDir(): string {
  return path.join(homeDir(), LEARN_BUILD_DIR_NAME, HOST_DIR_NAME);
}

/** Legacy global directory `~/.compagnon` (pre-isolation layout; never deleted). */
export function legacyCompagnonDir(): string {
  return path.join(homeDir(), LEARN_BUILD_DIR_NAME);
}

/** Settings file path (`~/.compagnon/pi/config.json`). */
export function configFilePath(): string {
  return path.join(compagnonDir(), CONFIG_FILE_NAME);
}

/**
 * Global learner profile (`~/.compagnon/pi/learner.md`): the harness-wide
 * experience, overall goal and preferences, reused by every project. The
 * project `.compagnon/profile.md` overrides its preferences per project.
 */
export function learnerProfilePath(): string {
  return path.join(compagnonDir(), "learner.md");
}

/**
 * One-time migration from the legacy `~/.compagnon/` to this harness's
 * `~/.compagnon/pi/`: copy `config.json`, `deck.json` and `concepts.json`
 * once, when no marker file is present.
 *
 * A missing host directory is staged and renamed into place, so it appears
 * with all its files at once or not at all. If the host directory already
 * exists (created by an older run), only the missing files are copied and
 * existing host state is never overwritten. The legacy directory is NEVER
 * deleted nor modified beyond the marker, and any failure is swallowed
 * (fail-open): learning must never prevent a session from starting — the next
 * start simply retries. Never throws.
 */
export function migrateLegacyGlobalDir(): void {
  try {
    const host = compagnonDir();
    const legacy = legacyCompagnonDir();
    const marker = path.join(legacy, MIGRATION_MARKER_NAME);
    const writeMarker = () => fs.writeFileSync(marker, `${new Date().toISOString()}\n`, { mode: 0o600 });
    if (fs.existsSync(marker) || !fs.existsSync(legacy)) return;

    // Host dir already exists (older run): fill only the missing files.
    if (fs.existsSync(host)) {
      for (const name of MIGRATABLE_FILE_NAMES) {
        const src = path.join(legacy, name);
        const dst = path.join(host, name);
        if (!fs.existsSync(src) || fs.existsSync(dst)) continue;
        const tmp = path.join(
          path.dirname(host),
          `.${name}.migrate.${process.pid}.${Date.now()}.tmp`,
        );
        try {
          const data = fs.readFileSync(src);
          const fd = fs.openSync(tmp, "w", 0o600);
          try {
            fs.writeFileSync(fd, data);
            fs.fsyncSync(fd); // a crash never leaves a half-written copy
          } finally {
            fs.closeSync(fd);
          }
          fs.renameSync(tmp, dst);
        } catch {
          try {
            fs.rmSync(tmp, { force: true });
          } catch {
            /* best effort: a stray temp file is inert */
          }
        }
      }
      writeMarker();
      return;
    }

    // Fresh host dir: stage all existing legacy files, then rename into place.
    const staging = path.join(
      path.dirname(host),
      `.${HOST_DIR_NAME}.migrate.${process.pid}.${Date.now()}.tmp`,
    );
    let staged = false;
    let copied = false;
    try {
      fs.mkdirSync(staging, { recursive: true });
      staged = true;
      for (const name of MIGRATABLE_FILE_NAMES) {
        let data: Buffer;
        try {
          data = fs.readFileSync(path.join(legacy, name));
        } catch {
          continue; // absent legacy file → nothing to copy
        }
        const fd = fs.openSync(path.join(staging, name), "w", 0o600);
        try {
          fs.writeFileSync(fd, data);
          fs.fsyncSync(fd); // a crash never leaves a half-written copy
        } finally {
          fs.closeSync(fd);
        }
        copied = true;
      }
      // Another process may have migrated meanwhile: never overwrite it.
      if (fs.existsSync(host)) return;
      if (!copied) {
        fs.rmSync(staging, { recursive: true, force: true });
        staged = false;
        writeMarker();
        return;
      }
      fs.renameSync(staging, host);
      staged = false;
    } finally {
      if (staged) {
        try {
          fs.rmSync(staging, { recursive: true, force: true });
        } catch {
          /* best effort: an empty staging directory is harmless */
        }
      }
    }
    writeMarker();
  } catch {
    // fail-open: defaults carry the session; the next start retries
  }
}

/** Engine defaults; a fresh install needs no config file at all. */
export function defaultConfig(): CompagnonConfig {
  return {
    level: DEFAULT_LEVEL,
    gate: "off",
    mode: "sidecar",
    builder: "auto",
    dashboard: { autoOpen: false, port: DEFAULT_PORT },
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function pickEnum<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  if (typeof value !== "string") return fallback;
  const normalized = value.trim().toLowerCase();
  return allowed.includes(normalized as T) ? (normalized as T) : fallback;
}

/** Integers inside [min, max]; anything else keeps the default. */
function pickInt(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== "number" || !Number.isInteger(value)) return fallback;
  return value >= min && value <= max ? value : fallback;
}

function pickBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

/**
 * Merge unknown JSON into a valid config, field by field, over the defaults:
 * a missing, mistyped or out-of-range field keeps its default rather than
 * failing the whole file.
 */
export function normalizeConfig(raw: unknown): CompagnonConfig {
  const defaults = defaultConfig();
  if (!isRecord(raw)) return defaults;
  const dashboard = isRecord(raw.dashboard) ? raw.dashboard : {};
  return {
    level: pickInt(raw.level, LEVEL_MIN, LEVEL_MAX, defaults.level),
    gate: pickEnum<CompagnonGate>(raw.gate, GATES, defaults.gate),
    mode: pickEnum<CompagnonMode>(raw.mode, MODES, defaults.mode),
    builder: pickEnum<CompagnonBuilder>(raw.builder, BUILDERS, defaults.builder),
    dashboard: {
      autoOpen: pickBoolean(dashboard.autoOpen, defaults.dashboard.autoOpen),
      port: pickInt(dashboard.port, 1, 65535, defaults.dashboard.port),
    },
  };
}

/** Settings from disk (after the one-time legacy migration); absent, unreadable, corrupt or partial → defaults. */
export function loadConfig(): CompagnonConfig {
  migrateLegacyGlobalDir();
  try {
    const text = fs.readFileSync(configFilePath(), "utf8");
    return normalizeConfig(JSON.parse(text));
  } catch {
    return defaultConfig();
  }
}

/**
 * Persist settings atomically (write a sibling temp file, then rename) and
 * create the directory when needed. Returns `false` instead of throwing.
 */
export function saveConfig(cfg: CompagnonConfig): boolean {
  const dir = compagnonDir();
  const file = path.join(dir, CONFIG_FILE_NAME);
  const tmp = path.join(dir, `.${CONFIG_FILE_NAME}.${process.pid}.${Date.now()}.tmp`);
  let created = false;
  try {
    const data = `${JSON.stringify(normalizeConfig(cfg), null, 2)}\n`;
    fs.mkdirSync(dir, { recursive: true });
    const fd = fs.openSync(tmp, "w", 0o600);
    created = true;
    try {
      fs.writeFileSync(fd, data, "utf8");
      // Flush before the rename so a crash cannot leave an empty config.
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(tmp, file);
    created = false;
    return true;
  } catch {
    if (created) {
      try {
        fs.rmSync(tmp, { force: true });
      } catch {
        // Best effort: the temp file is ignored unless it is named config.json.
      }
    }
    return false;
  }
}
