/**
 * Global settings persistence for pi-learn-build — a pure module.
 *
 * Owns `~/.learn-build/config.json`: defaults, tolerant load, atomic save.
 * Shared by the gate, the dial and the mode commands (tasks/decisions.md D13).
 *
 * Contract: README §Configuration, doc/03 §Deux emplacements,
 * doc/05-DIAL-ET-GATE.md (defaults), doc/06 (dashboard port).
 * Constraints (doc/09): pure — `node:*` built-ins only, no pi/TypeBox import,
 * and never throws: learning must never prevent a coding session from starting.
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/** `~/.learn-build/` global directory name (cross-project state). */
export const LEARN_BUILD_DIR_NAME = ".learn-build";
/** Settings file inside the global directory. */
export const CONFIG_FILE_NAME = "config.json";

export type LbGate = "on" | "off";
export type LbMode = "sidecar" | "inline" | "light" | "off";
export type LbBuilder = "auto" | "hc" | "subagent";

export interface LbDashboardConfig {
  autoOpen: boolean;
  port: number;
}

export interface LbConfig {
  /** Autonomy dial, 0-5 (doc/05). */
  level: number;
  /** Approval gate: read-only by default, writes blocked when armed. */
  gate: LbGate;
  /** Where teaching happens: sidecar chat, inline, light, off. */
  mode: LbMode;
  /** Who runs implementation steps. */
  builder: LbBuilder;
  /** Local dashboard behaviour. */
  dashboard: LbDashboardConfig;
}

export const LEVEL_MIN = 0;
export const LEVEL_MAX = 5;
export const DEFAULT_LEVEL = 1;
export const DEFAULT_PORT = 4747;

const GATES: readonly LbGate[] = ["on", "off"];
const MODES: readonly LbMode[] = ["sidecar", "inline", "light", "off"];
const BUILDERS: readonly LbBuilder[] = ["auto", "hc", "subagent"];

/** `~/.learn-build` (dirname only; the directory may not exist yet). */
export function learnBuildDir(): string {
  return path.join(os.homedir(), LEARN_BUILD_DIR_NAME);
}

/** Settings file path (`~/.learn-build/config.json`). */
export function configFilePath(): string {
  return path.join(learnBuildDir(), CONFIG_FILE_NAME);
}

/** Engine defaults; a fresh install needs no config file at all. */
export function defaultConfig(): LbConfig {
  return {
    level: DEFAULT_LEVEL,
    gate: "off",
    mode: "sidecar",
    builder: "auto",
    dashboard: { autoOpen: true, port: DEFAULT_PORT },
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
export function normalizeConfig(raw: unknown): LbConfig {
  const defaults = defaultConfig();
  if (!isRecord(raw)) return defaults;
  const dashboard = isRecord(raw.dashboard) ? raw.dashboard : {};
  return {
    level: pickInt(raw.level, LEVEL_MIN, LEVEL_MAX, defaults.level),
    gate: pickEnum<LbGate>(raw.gate, GATES, defaults.gate),
    mode: pickEnum<LbMode>(raw.mode, MODES, defaults.mode),
    builder: pickEnum<LbBuilder>(raw.builder, BUILDERS, defaults.builder),
    dashboard: {
      autoOpen: pickBoolean(dashboard.autoOpen, defaults.dashboard.autoOpen),
      port: pickInt(dashboard.port, 1, 65535, defaults.dashboard.port),
    },
  };
}

/** Settings from disk; absent, unreadable, corrupt or partial → defaults. */
export function loadConfig(): LbConfig {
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
export function saveConfig(cfg: LbConfig): boolean {
  const dir = learnBuildDir();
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
