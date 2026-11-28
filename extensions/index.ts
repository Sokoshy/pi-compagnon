/**
 * pi-learn-build — extension entry point.
 *
 * Phase 1: lb_question (via question.ts), state discovery + automatic restore
 * (state.ts/restore.ts), approval-polarity gate (gate.ts, off by default),
 * and the /learnbuild learn|status|gate commands.
 *
 * Invariants (doc/00, doc/03, doc/05, doc/08):
 * - Learning never prevents a session from coding: every hook fails silently.
 * - A pending checkpoint is never an approval; restarting/compacting is not
 *   approval. Approval lives in memory only (lost on restart).
 * - No UI dependency: dialogs only where ctx.hasUI; no screen parsing.
 * - No hard dependency on hc/herdr-app, Context7, Python, MCP, or any remote
 *   service.
 */

import { fileURLToPath } from "node:url";
import path from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

import {
	discoverStateDir,
	profileIsActive,
	hasPendingDecision,
} from "./state.ts";
import { buildRestoreMessage, RESTORE_CUSTOM_TYPE } from "./restore.ts";
import { loadConfig, saveConfig, type LbConfig } from "./config.ts";
import { registerQuestionTool, type LbQuestionDetails } from "./question.ts";
import {
	registerGate,
	createGateState,
	type GateHandle,
	MUTATION_BUDGET,
} from "./gate.ts";

const PKG_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SKILL_DIR = path.join(PKG_DIR, "skills", "learn-build");

const COMPACT_INSTRUCTIONS = [
	"pi-learn-build is active in this session.",
	"When summarizing, preserve the learner's pending learning decisions (the `## Pending decision` section of progress.md is the durable record).",
	"A pending Implementation checkpoint is NOT an approval: restarting or compacting is not approval, and no write budget is considered granted unless the user answered the checkpoint.",
].join(" ");

export default function (pi: ExtensionAPI): void {
	// ------------------------------------------------------------------
	// Config + gate (approval state is memory-only, never persisted).
	// ------------------------------------------------------------------
	let config: LbConfig = loadConfig();
	const gateState = createGateState(config.gate === "on");
	const isShipped = () => gateState.shipUntil != null && gateState.shipUntil > Date.now();
	const gateHandle: GateHandle = {
		state: gateState,
		approveStep() {
			gateState.budget = MUTATION_BUDGET;
		},
		ship(minutes, reason) {
			const mins = minutes > 0 ? minutes : 10;
			gateState.shipUntil = Date.now() + mins * 60_000;
			gateState.shipReason = reason;
		},
		setEnabled(enabled) {
			gateState.enabled = enabled;
			if (!enabled) {
				// Turning the gate off must not leave a stale ship window.
				gateState.shipUntil = null;
				gateState.shipReason = undefined;
			}
			gateState.budget = 0;
			config.gate = enabled ? "on" : "off";
			saveConfig(config);
		},
		persist() {
			saveConfig(config);
		},
	};
	registerGate(pi, gateHandle);

	// ------------------------------------------------------------------
	// Tools
	// ------------------------------------------------------------------
	registerQuestionTool(pi);

	// An answered Implementation checkpoint grants the write budget. Only a
	// real user answer counts (details.grantedImplement is set by the tool
	// only when the user picked an option; cancel/timeout never approve).
	pi.on("tool_result", (event) => {
		try {
			if (event.toolName !== "lb_question") return;
			const details = event.details as LbQuestionDetails | undefined;
			if (details?.grantedImplement && details.answer != null) {
				gateHandle.approveStep();
			}
		} catch {
			// Learning never blocks a session.
		}
	});

	// ------------------------------------------------------------------
	// Restore: session_start (all reasons) + re-injection after compaction.
	// Pointers only, no turn triggered, silent on any error.
	// ------------------------------------------------------------------
	const injectRestore = (ctx: { cwd: string }) => {
		try {
			const stateDir = discoverStateDir(ctx.cwd);
			if (!stateDir) return;
			const profile = path.join(stateDir.dir, "profile.md");
			if (!profileIsActive(profile)) return;
			pi.sendMessage({
				customType: RESTORE_CUSTOM_TYPE,
				content: buildRestoreMessage(stateDir.dir, SKILL_DIR),
				display: false,
			});
		} catch {
			// Never let the learning state break the session.
		}
	};

	pi.on("session_start", (event, ctx) => {
		try {
			// Startup config reload keeps /learnbuild gate changes across /reload.
			config = loadConfig();
			gateState.enabled = config.gate === "on";
		} catch {
			/* keep previous config */
		}
		injectRestore(ctx);
	});

	pi.on("session_before_compact", (event) => {
		try {
			const current = (event as { customInstructions?: string }).customInstructions;
			(event as { customInstructions?: string }).customInstructions = current
				? `${current}\n\n${COMPACT_INSTRUCTIONS}`
				: COMPACT_INSTRUCTIONS;
		} catch {
			// Compaction must proceed unchanged.
		}
	});

	pi.on("session_compact", (_event, ctx) => {
		injectRestore(ctx);
	});

	// ------------------------------------------------------------------
	// Commands (doc/04). Subcommand autocomplete; graceful in every mode.
	// ------------------------------------------------------------------
	const SUBCOMMANDS = ["learn", "status", "gate on", "gate off"];

	pi.registerCommand("learnbuild", {
		description: "pi-learn-build: learning mode while the AI writes the code",
		getArgumentCompletions: (prefix: string) => {
			const hits = SUBCOMMANDS.filter((s) => s.startsWith(prefix));
			return hits.length > 0 ? hits.map((value) => ({ value, label: value })) : null;
		},
		handler: async (args, ctx) => {
			try {
				const [sub, ...rest] = (args ?? "").trim().split(/\s+/).filter(Boolean);

				if (sub === "learn") {
					const task = rest.join(" ").trim();
					const skillInvocation = task
						? `/skill:learn-build ${task}`
						: "/skill:learn-build";
					// Dispatch the skill (expandPromptTemplates expands skill commands).
					if (ctx.isIdle()) {
						pi.sendUserMessage(skillInvocation, { expandPromptTemplates: true });
					} else {
						pi.sendUserMessage(skillInvocation, {
							expandPromptTemplates: true,
							deliverAs: "followUp",
						});
					}
					return;
				}

				if (sub === "status") {
					const stateDir = discoverStateDir(ctx.cwd);
					const gateOn = gateState.enabled && !isShipped();
					const lines = [
						`learnbuild ▸ gate ${gateOn ? "on" : "off"}${isShipped() ? " (shipped)" : ""}` +
							(gateState.enabled && !isShipped()
								? ` · budget ${gateState.budget}/${MUTATION_BUDGET}`
								: ""),
						stateDir
							? `state: ${stateDir.dir} (${stateDir.legacy ? "legacy" : "active"})` +
								(hasPendingDecision(path.join(stateDir.dir, "progress.md"))
									? " · pending decision(s) in progress.md"
									: "")
							: "state: none (onboarding will run on /learnbuild learn)",
						`mode: ${config.mode} · level: ${config.level} · builder: ${config.builder}`,
					];
					ctx.ui.notify(lines.join("\n"), "info");
					return;
				}

				if (sub === "gate") {
					const value = rest[0];
					if (value !== "on" && value !== "off") {
						ctx.ui.notify("Usage: /learnbuild gate on|off", "warning");
						return;
					}
					gateHandle.setEnabled(value === "on");
					ctx.ui.notify(
						`Gate ${value === "on" ? "armed: writes need an approved Implementation checkpoint" : "disarmed"}.`,
						"info",
					);
					return;
				}

				ctx.ui.notify(
					"Usage: /learnbuild learn [task] · status · gate on|off",
					"warning",
				);
			} catch {
				try {
					ctx.ui.notify("learnbuild: command failed (session continues normally)", "error");
				} catch {
					/* never break the session */
				}
			}
		},
	});
}

