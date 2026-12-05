/**
 * Global settings persistence: owns `~/.compagnon/pi/config.json` (defaults,
 * tolerant load, atomic save). Pure module.
 * Contract: README §Configuration, doc/03 §Deux emplacements, doc/05, doc/06.
 * Constraints (doc/09): `node:*` only, no pi/TypeBox import, never throws.
 * One-time legacy migration copies the state files once (marker `.migrated-pi`;
 * the legacy dir is never deleted) — see migrateLegacyGlobalDir.
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/** `~/.compagnon/` global directory name (cross-project state). */
export const LEARN_BUILD_DIR_NAME = ".compagnon";
/**
/** Per-harness subdir (`pi/`): isolates the shared legacy root so two harnesses never write the same files. */
export const HOST_DIR_NAME = "pi";
export const CONFIG_FILE_NAME = "config.json";
export const MIGRATION_MARKER_NAME = ".migrated-pi";
const MIGRATABLE_FILE_NAMES = ["config.json", "deck.json", "concepts.json"] as const;

export type CompagnonGate = "on" | "off";
export type CompagnonMode = "sidecar" | "inline" | "light" | "off";
export type CompagnonBuilder = "auto" | "hc" | "subagent";

export interface CompagnonDashboardConfig {
  /** Open the system browser once per session at startup — default false: the server starts with the session, the browser only via `/compagnon dashboard`. */
  autoOpen: boolean;
  port: number;
}

export interface CompagnonConfig {
  level: number;
  /** Approval gate: read-only by default, writes blocked when armed. */
  gate: CompagnonGate;
  mode: CompagnonMode;
  builder: CompagnonBuilder;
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
 * `process.env.HOME` first on POSIX: Bun resolves `os.homedir()` once at
 * startup, so the explicit read keeps `HOME=` overrides (tests) working on both runtimes.
 */
function homeDir(): string {
  if (process.platform !== "win32") {
    const envHome = process.env.HOME;
    if (typeof envHome === "string" && envHome.trim() !== "") return envHome;
  }
  return os.homedir();
}

export function compagnonDir(): string {
  return path.join(homeDir(), LEARN_BUILD_DIR_NAME, HOST_DIR_NAME);
}

/** Legacy global directory `~/.compagnon` (pre-isolation layout; never deleted). */
export function legacyCompagnonDir(): string {
  return path.join(homeDir(), LEARN_BUILD_DIR_NAME);
}

export function configFilePath(): string {
  return path.join(compagnonDir(), CONFIG_FILE_NAME);
}

/**
 * Global learner profile (`~/.compagnon/pi/learner.md`): harness-wide experience,
 * goal and preferences — the project `.compagnon/profile.md` overrides them per project.
 */
export function learnerProfilePath(): string {
  return path.join(compagnonDir(), "learner.md");
}

/**
 * One-time copy of config/deck/concepts from legacy `~/.compagnon/` into the host
 * dir — staged + renamed (all-at-once), never overwriting existing host state, legacy
 * never deleted (marker `.migrated-pi`). Fail-open: never throws, the next start retries.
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

function pickInt(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== "number" || !Number.isInteger(value)) return fallback;
  return value >= min && value <= max ? value : fallback;
}

function pickBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

/**
 * Merge unknown JSON over the defaults field by field: a missing, mistyped or
 * out-of-range field keeps its default — a corrupt/partial file never fails the load.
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

/** Atomic save (temp sibling + fsync + rename, dir created); returns `false` instead of throwing. */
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
