/**
 * compagnon_question — checkpoint & onboarding picker for pi-compagnon.
 *
 * ONE question, 2-4 options with optional descriptions, plus a final
 * "Type something." entry (free-form answer) in the TUI component. Adapted
 * from pi's examples/extensions/question.ts, degraded per mode instead of
 * blocking (doc/08 §Règles de code 1-2, doc/02 §Tool compagnon_question):
 *
 *   TUI        -> ctx.ui.custom() picker (no timeout: a human is watching);
 *                 ctx.ui.select() fallback if custom() is unavailable;
 *                 plain-text fallback if the dialog itself fails.
 *   RPC        -> ctx.ui.select() dialog with RPC_DIALOG_TIMEOUT_MS (D14)
 *                 because external UIs only render strings.
 *   print/json -> immediate plain-text fallback: never a dialog, never a
 *                 pending await (hasUI === false).
 *
 * Approval (D11): details.grantedImplement is true only when the call declared
 * grants: "implement" AND the human picked one of the listed options. A custom
 * (typed) answer, a cancellation, a dialog timeout and the text fallback are
 * NOT an approval, so the gate never unlocks on them.
 *
 * No screen/stderr parsing, no external dependency (TypeBox and the pi API are
 * hosted by pi), erasable TypeScript only.
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import {
	Editor,
	type EditorTheme,
	Key,
	matchesKey,
	Text,
	visibleWidth,
	wrapTextWithAnsi,
} from "@earendil-works/pi-tui";
import { Type } from "typebox";

// ---------------------------------------------------------------------------
// Contract
// ---------------------------------------------------------------------------

export interface CompagnonQuestionDetails {
	question: string;
	header?: string;
	options: string[];
	answer: string | null;
	wasCustom?: boolean;
	grantedImplement: boolean;
	/** True when the approved step is delegated to the builder (doc/07). */
	delegated?: boolean;
}

/** Hook deciding whether an approved implementation step is delegated (doc/07). */
export interface QuestionToolOptions {
	onApproval?: (question: string, label: string) => "delegate" | "grant";
}

interface CompagnonQuestionOption {
	label: string;
	description?: string;
}

type Grants = "implement";

interface CompagnonQuestionParams {
	question: string;
	header?: string;
	options: CompagnonQuestionOption[];
	grants?: Grants;
}

const MIN_OPTIONS = 2;
const MAX_OPTIONS = 4;
const MAX_HEADER_LENGTH = 12;
const CUSTOM_OPTION_LABEL = "Type something.";

/**
 * D14: a dialog in RPC mode can block only as long as a human might plausibly
 * take, then degrades to the text fallback. TUI never times out (human present).
 */
export const RPC_DIALOG_TIMEOUT_MS = 15 * 60 * 1000;

const NO_ANSWER_HINT =
	"The user did not answer the picker. Ask the question in plain text with numbered options, then end your turn and wait for the explicit reply.";

const OptionSchema = Type.Object({
	label: Type.String({ description: "Short display label for this option (one line)" }),
	description: Type.Optional(
		Type.String({ description: "Optional one-line explanation shown under the label" }),
	),
});

const CompagnonQuestionParamsSchema = Type.Object({
	question: Type.String({
		description: "The single checkpoint or onboarding question to ask (never a reasoning question)",
	}),
	header: Type.Optional(
		Type.String({
			description: 'Short context label, 12 characters max (e.g. "Design", "Implement")',
		}),
	),
	options: Type.Array(OptionSchema, {
		description: "2 to 4 options the learner can pick from",
	}),
	grants: Type.Optional(
		Type.Literal("implement", {
			description:
				'Only for an Implementation checkpoint: picking a listed option approves one implementation step (D11). Omit for Design and onboarding questions.',
		}),
	),
});

// ---------------------------------------------------------------------------
// Result helpers (details shape is identical for every outcome)
// ---------------------------------------------------------------------------

function detailsFor(
	question: string,
	header: string | undefined,
	options: CompagnonQuestionOption[],
	answer: string | null,
	wasCustom: boolean,
	grantedImplement: boolean,
): CompagnonQuestionDetails {
	const details: CompagnonQuestionDetails = {
		question,
		options: options.map((option) => option.label),
		answer,
		wasCustom,
		grantedImplement,
	};
	if (header) details.header = header;
	return details;
}

function textResult(text: string, details: CompagnonQuestionDetails) {
	return { content: [{ type: "text" as const, text }], details };
}

function errorResult(
	text: string,
	question: string,
	header: string | undefined,
	options: CompagnonQuestionOption[],
) {
	return {
		content: [{ type: "text" as const, text }],
		details: detailsFor(question, header, options, null, false, false),
		isError: true,
	};
}

function selectedResult(
	question: string,
	header: string | undefined,
	options: CompagnonQuestionOption[],
	index: number,
	grants: Grants | undefined,
	delegated = false,
) {
	const label = options[index].label;
	const text = delegated
		? `User selected: ${index + 1}. ${label} — approved. The step is delegated to the builder: do NOT implement it yourself. Wait for the builder's implementation report, then present it (✦ Implementation report) with the diff and ask the learner to validate.`
		: `User selected: ${index + 1}. ${label}`;
	const details = detailsFor(question, header, options, label, false, grants === "implement");
	if (delegated) details.delegated = true;
	return textResult(text, details);
}

function writtenResult(
	question: string,
	header: string | undefined,
	options: CompagnonQuestionOption[],
	answer: string,
) {
	return textResult(
		`User wrote: ${answer}`,
		detailsFor(question, header, options, answer, true, false),
	);
}

function cancelledResult(
	question: string,
	header: string | undefined,
	options: CompagnonQuestionOption[],
) {
	return textResult(
		"User cancelled the picker.",
		detailsFor(question, header, options, null, false, false),
	);
}

function noAnswerResult(
	question: string,
	header: string | undefined,
	options: CompagnonQuestionOption[],
) {
	return textResult(NO_ANSWER_HINT, detailsFor(question, header, options, null, false, false));
}

/**
 * print / json (and any mode without UI): hand the question back to the model
 * as a plain-text instruction. Never dialogs, never await.
 */
function headlessResult(
	question: string,
	header: string | undefined,
	options: CompagnonQuestionOption[],
) {
	const lines = [
		"Ask this question in plain text with numbered options (1., 2., …), then END YOUR TURN and wait for the user's explicit reply.",
		`Question: ${question}`,
	];
	if (options.length > 0) {
		lines.push("Options:");
		for (let i = 0; i < options.length; i++) {
			const option = options[i];
			lines.push(`${i + 1}. ${option.label}${option.description ? ` — ${option.description}` : ""}`);
		}
	}
	return textResult(lines.join("\n"), detailsFor(question, header, options, null, false, false));
}

// ---------------------------------------------------------------------------
// Validation (our own refusal message: pi-schema must not pre-empt it)
// ---------------------------------------------------------------------------

function validateQuestion(
	question: string,
	header: string | undefined,
	options: CompagnonQuestionOption[],
): string | null {
	if (!question) {
		return "compagnon_question: question is empty. Pass exactly one checkpoint or onboarding question.";
	}
	if (header && [...header].length > MAX_HEADER_LENGTH) {
		return `compagnon_question: header must be ${MAX_HEADER_LENGTH} characters or fewer (got ${[...header].length}). Shorten it, e.g. "Design".`;
	}
	if (options.length < MIN_OPTIONS) {
		return `compagnon_question: at least ${MIN_OPTIONS} options are required (got ${options.length}). One option cannot confirm anything — ask a numbered question in chat instead.`;
	}
	if (options.length > MAX_OPTIONS) {
		return `compagnon_question: at most ${MAX_OPTIONS} options are allowed (got ${options.length}). Merge the extra choices, or ask the open question in chat as free text.`;
	}
	return null;
}

function dialogTitle(header: string | undefined, question: string): string {
	return header ? `${header} — ${question}` : question;
}

// ---------------------------------------------------------------------------
// TUI: custom picker (options + descriptions + "Type something.")
// ---------------------------------------------------------------------------

type DisplayOption = CompagnonQuestionOption & { isOther?: boolean };

type TuiChoice =
	| { kind: "option"; answer: string; index: number }
	| { kind: "custom"; answer: string }
	| { kind: "cancelled" };

/**
 * Free-form answers use a sentinel object instead of null, so that an explicit
 * Escape (a real cancellation) stays distinguishable from `custom()` returning
 * undefined (component unavailable -> select fallback).
 */
async function pickWithTui(
	ctx: ExtensionContext,
	question: string,
	header: string | undefined,
	options: CompagnonQuestionOption[],
): Promise<TuiChoice | undefined> {
	const allOptions: DisplayOption[] = [...options, { label: CUSTOM_OPTION_LABEL, isOther: true }];

	return ctx.ui.custom<TuiChoice>((tui, theme, _keybindings, done) => {
		let optionIndex = 0;
		let editMode = false;
		let cachedLines: string[] | undefined;

		const editorTheme: EditorTheme = {
			borderColor: (s) => theme.fg("accent", s),
			selectList: {
				selectedPrefix: (t) => theme.fg("accent", t),
				selectedText: (t) => theme.fg("accent", t),
				description: (t) => theme.fg("muted", t),
				scrollInfo: (t) => theme.fg("dim", t),
				noMatch: (t) => theme.fg("warning", t),
			},
		};
		const editor = new Editor(tui, editorTheme);

		editor.onSubmit = (value) => {
			const trimmed = value.trim();
			if (trimmed) {
				done({ kind: "custom", answer: trimmed });
				return;
			}
			editMode = false;
			editor.setText("");
			refresh();
		};

		function refresh(): void {
			cachedLines = undefined;
			tui.requestRender();
		}

		function handleInput(data: string): void {
			if (editMode) {
				if (matchesKey(data, Key.escape)) {
					editMode = false;
					editor.setText("");
					refresh();
					return;
				}
				editor.handleInput(data);
				refresh();
				return;
			}

			if (matchesKey(data, Key.up)) {
				optionIndex = Math.max(0, optionIndex - 1);
				refresh();
				return;
			}
			if (matchesKey(data, Key.down)) {
				optionIndex = Math.min(allOptions.length - 1, optionIndex + 1);
				refresh();
				return;
			}

			if (matchesKey(data, Key.enter)) {
				const selected = allOptions[optionIndex];
				if (selected.isOther) {
					editMode = true;
					refresh();
				} else {
					done({ kind: "option", answer: selected.label, index: optionIndex + 1 });
				}
				return;
			}

			if (matchesKey(data, Key.escape)) {
				done({ kind: "cancelled" });
			}
		}

		function render(width: number): string[] {
			if (cachedLines) return cachedLines;

			const lines: string[] = [];
			const renderWidth = Math.max(1, width);

			function addWrapped(text: string): void {
				lines.push(...wrapTextWithAnsi(text, renderWidth));
			}

			function addWrappedWithPrefix(prefix: string, text: string): void {
				const prefixWidth = visibleWidth(prefix);
				if (prefixWidth >= renderWidth) {
					addWrapped(prefix + text);
					return;
				}
				const wrapped = wrapTextWithAnsi(text, renderWidth - prefixWidth);
				const continuationPrefix = " ".repeat(prefixWidth);
				for (let i = 0; i < wrapped.length; i++) {
					lines.push(`${i === 0 ? prefix : continuationPrefix}${wrapped[i]}`);
				}
			}

			if (header) {
				const title = ` ${header} `;
				const fill = Math.max(0, renderWidth - visibleWidth(title));
				const left = Math.floor(fill / 2);
				lines.push(
					theme.fg("accent", "─".repeat(left)) +
						theme.fg("accent", theme.bold(title)) +
						theme.fg("accent", "─".repeat(fill - left)),
				);
			} else {
				lines.push(theme.fg("accent", "─".repeat(renderWidth)));
			}

			addWrappedWithPrefix(" ", theme.fg("text", question));
			lines.push("");

			for (let i = 0; i < allOptions.length; i++) {
				const option = allOptions[i];
				const selected = i === optionIndex;
				const isOther = option.isOther === true;
				const prefix = selected ? theme.fg("accent", "> ") : "  ";
				const label = `${i + 1}. ${option.label}${isOther && editMode ? " ✎" : ""}`;
				const color = selected || (isOther && editMode) ? "accent" : "text";

				addWrappedWithPrefix(prefix, theme.fg(color, label));

				if (option.description) {
					addWrappedWithPrefix("     ", theme.fg("muted", option.description));
				}
			}

			if (editMode) {
				lines.push("");
				addWrappedWithPrefix(" ", theme.fg("muted", "Your answer:"));
				for (const line of editor.render(Math.max(1, renderWidth - 2))) {
					lines.push(` ${line}`);
				}
			}

			lines.push("");
			if (editMode) {
				addWrappedWithPrefix(" ", theme.fg("dim", "Enter to submit • Esc back to options"));
			} else {
				addWrappedWithPrefix(" ", theme.fg("dim", "↑↓ navigate • Enter to select • Esc to cancel"));
			}
			lines.push(theme.fg("accent", "─".repeat(renderWidth)));

			cachedLines = lines;
			return lines;
		}

		return {
			render,
			invalidate: () => {
				cachedLines = undefined;
			},
			handleInput,
		};
	});
}

async function askInTui(
	ctx: ExtensionContext,
	question: string,
	header: string | undefined,
	options: CompagnonQuestionOption[],
	grants: Grants | undefined,
	onApproval?: QuestionToolOptions["onApproval"],
) {
	let choice: TuiChoice | undefined;
	try {
		choice = await pickWithTui(ctx, question, header, options);
	} catch {
		choice = undefined;
	}

	// custom() unavailable or failed unexpectedly: plain labels dialog, no timeout.
	if (choice === undefined) {
		const labels = options.map((option) => option.label);
		let picked: string | undefined;
		try {
			picked = await ctx.ui.select(dialogTitle(header, question), labels);
		} catch {
			return headlessResult(question, header, options);
		}
		if (picked === undefined) return cancelledResult(question, header, options);
		const index = labels.indexOf(picked);
		return index >= 0
			? selectedResult(question, header, options, index, grants, delegation(question, options[index].label, grants, onApproval))
			: writtenResult(question, header, options, picked);
	}

	if (choice.kind === "cancelled") return cancelledResult(question, header, options);
	if (choice.kind === "custom") {
		return writtenResult(question, header, options, choice.answer);
	}

	const index = choice.index - 1;
	if (index >= 0 && index < options.length) {
		return selectedResult(question, header, options, index, grants, delegation(question, options[index].label, grants, onApproval));
	}
	return writtenResult(question, header, options, choice.answer);
}

// ---------------------------------------------------------------------------
// RPC: one select dialog, descriptions folded into the option strings
// ---------------------------------------------------------------------------

async function askInRpc(
	ctx: ExtensionContext,
	signal: AbortSignal | undefined,
	question: string,
	header: string | undefined,
	options: CompagnonQuestionOption[],
	grants: Grants | undefined,
	onApproval?: QuestionToolOptions["onApproval"],
) {
	const labels = options.map((option) => option.label);
	const optionStrings = options.map((option) =>
		option.description ? `${option.label} — ${option.description}` : option.label,
	);

	const dialogOptions = {
		timeout: RPC_DIALOG_TIMEOUT_MS,
		blockedKind: grants === "implement" ? ("permission" as const) : ("question" as const),
		...(signal ? { signal } : {}),
	};

	let picked: string | undefined;
	try {
		picked = await ctx.ui.select(dialogTitle(header, question), optionStrings, dialogOptions);
	} catch {
		return headlessResult(question, header, options);
	}

	if (picked === undefined) return noAnswerResult(question, header, options);

	// Some clients echo the label without its description: accept both shapes.
	let index = optionStrings.indexOf(picked);
	if (index < 0) index = labels.indexOf(picked);
	if (index >= 0) return selectedResult(question, header, options, index, grants, delegation(question, options[index].label, grants, onApproval));

	return writtenResult(question, header, options, picked);
}

/**
 * An approved implementation step is delegated to the builder only when the
 * orchestrator's hook says so (doc/07). No hook, no grants → normal approval.
 */
function delegation(
	question: string,
	label: string,
	grants: Grants | undefined,
	onApproval: QuestionToolOptions["onApproval"],
): boolean {
	if (grants !== "implement" || !onApproval) return false;
	try {
		return onApproval(question, label) === "delegate";
	} catch {
		return false; // the approval flow never breaks on a hook error
	}
}

// ---------------------------------------------------------------------------
// Registration
// ---------------------------------------------------------------------------

export function registerQuestionTool(pi: ExtensionAPI, opts: QuestionToolOptions = {}): void {
	pi.registerTool({
		name: "compagnon_question",
		label: "Compagnon Question",
		description:
			"Ask the learner ONE checkpoint or onboarding question and let them pick from 2-4 options. Use it for Design or Implementation confirmations and onboarding choices only; open reasoning questions belong in chat as free text. The learner can also type a free-form answer. Interactive and RPC sessions show a picker; headless modes return plain-text instructions instead of blocking.",
		promptSnippet:
			"Ask the learner one checkpoint or onboarding question with 2-4 options (picker, or plain-text fallback)",
		promptGuidelines: [
			"Use compagnon_question only for Design or Implementation confirmations and onboarding choices; open reasoning questions go in chat as free text.",
			"Write the checkpoint summary in chat before calling compagnon_question; the picker shows only the question and its options.",
			'Set grants: "implement" on compagnon_question when asking an Implementation checkpoint, so the user\'s approval unlocks the write budget.',
		],
		parameters: CompagnonQuestionParamsSchema,
		executionMode: "sequential",
		exposure: "model-only",

		async execute(_toolCallId, params: CompagnonQuestionParams, signal, _onUpdate, ctx) {
			const question = typeof params.question === "string" ? params.question.trim() : "";
			const header =
				typeof params.header === "string" && params.header.trim() ? params.header.trim() : undefined;
			const options: CompagnonQuestionOption[] = Array.isArray(params.options) ? params.options : [];
			const grants: Grants | undefined = params.grants === "implement" ? "implement" : undefined;

			const problem = validateQuestion(question, header, options);
			if (problem) return errorResult(problem, question, header, options);

			// print / json, and any mode without dialogs: text fallback, no await.
			if (!ctx.hasUI || (ctx.mode !== "tui" && ctx.mode !== "rpc")) {
				return headlessResult(question, header, options);
			}
			if (ctx.mode === "tui") {
				return await askInTui(ctx, question, header, options, grants, opts.onApproval);
			}
			return await askInRpc(ctx, signal, question, header, options, grants, opts.onApproval);
		},

		renderCall(args, theme, _context) {
			const question = typeof args.question === "string" ? args.question : "";
			const header =
				typeof args.header === "string" && args.header.trim() ? args.header.trim() : undefined;
			const opts = Array.isArray(args.options) ? args.options : [];

			let text = theme.fg("toolTitle", theme.bold("compagnon_question "));
			if (header) text += theme.fg("accent", `[${header}] `);
			text += theme.fg("muted", question);
			if (opts.length) {
				const labels = opts.map((option) => option.label).concat(CUSTOM_OPTION_LABEL);
				const numbered = labels.map((label, i) => `${i + 1}. ${label}`);
				text += `\n${theme.fg("dim", `  Options: ${numbered.join(", ")}`)}`;
			}
			return new Text(text, 0, 0);
		},

		renderResult(result, _options, theme, context) {
			const details = result.details as CompagnonQuestionDetails | undefined;
			const raw = result.content[0];
			const fallbackText = raw?.type === "text" ? raw.text : "";
			const failed =
				context?.isError === true || (result as { isError?: boolean }).isError === true;

			if (failed) {
				return new Text(theme.fg("error", fallbackText || "compagnon_question failed"), 0, 0);
			}
			if (!details) {
				return new Text(fallbackText, 0, 0);
			}
			if (details.answer === null) {
				const cancelled = fallbackText.startsWith("User cancelled");
				return new Text(
					cancelled ? theme.fg("warning", "Cancelled") : theme.fg("muted", fallbackText),
					0,
					0,
				);
			}
			if (details.wasCustom) {
				return new Text(
					theme.fg("success", "✓ ") +
						theme.fg("muted", "(wrote) ") +
						theme.fg("accent", details.answer),
					0,
					0,
				);
			}

			const index = details.options.indexOf(details.answer) + 1;
			const display = index > 0 ? `${index}. ${details.answer}` : details.answer;
			const approved = details.grantedImplement
				? theme.fg("success", " (implementation approved)")
				: "";
			return new Text(theme.fg("success", "✓ ") + theme.fg("accent", display) + approved, 0, 0);
		},
	});
}
