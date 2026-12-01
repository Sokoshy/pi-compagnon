# Onboarding

Guide one step at a time. Reuse answers already given; don't dump a questionnaire.
If the profile says `Onboarding reset: pending`, reuse only answers given after
that reset. Keep that marker while onboarding is incomplete; remove it on completion.
Don't restore previous preferences or understanding from conversation or backups.

Ask each onboarding choice with the `compagnon_question` tool when it is available
in your tool set: one question per call, 2–4 short numbered options with brief
descriptions, an optional header of at most 12 characters, then wait for the
reply. Without the tool, ask in plain text with the same numbered options.
One question per reply, never a printed imitation of a multi-page form.
Onboarding questions are setup choices, not build decisions: present them as
ordinary paragraphs (with the numbered options beneath), never wrapped in a
checkpoint callout such as `✦ Build checkpoint`. Open-ended answers belong in
chat.

Briefly explain: learning comes first. Ask for their approach, then give feedback,
explain unfamiliar concepts, and ask follow-ups where needed. Their reasoning shapes
the design; AI writes the agreed implementation. Suggestions aren't an automatic next
step. Project notes live in `.compagnon/`; the global profile lives in
`~/.compagnon/pi/learner.md`. Recommend ignoring those directories in Git. Don't
change `.gitignore` unless requested; announce the edit first if they ask for it.

Onboarding runs in two steps: the global profile once per harness, then the
project profile in `.compagnon/`. Never re-ask a global question inside the
project step, and never copy global answers into the project profile.

## Global profile (once per harness)

If `learner.md` is missing, create it once with the template in
state-templates.md, asking only what is unknown, one question at a time:

- Global experience: Beginner / Intermediate / Advanced.
- Overall goal: free text — e.g. "learn JS by working through Full Stack Open".
- Preferences, one question with two options:
  - `1. Use defaults` — Normal checkpoints, open-ended questions, AI writes code.
  - `2. Customize` — Adjust checkpoint frequency (Light / Normal / Frequent),
    question style (Open-ended / Multiple choice / Mixed), and coding
    preference (AI writes / A mix / More hands-on), each as a separate question.

If the project `profile.md` already carries these fields (an older
single-profile layout), reuse its experience, goal and preference lines to seed
`learner.md` without re-asking them, then remove the duplicated global fields
from the project profile (keep the project situation, stack, domain, optional
project goal and any project-specific overrides) so `learner.md` is the single
source for global values. If they want to skip, mark unknown answers
`Not specified` and keep going. When `learner.md` already exists, never re-run
this step — read it and move on to the project step.

## Project profile

Unless already answered, first ask "What are we doing?" with these options:
`1. New project`, `2. Existing repo`, `3. Known project`. Don't infer the answer
from an empty folder. Wait for each answer before the next question.

- **New:** Ask what they're building if unknown. Mark proposed architecture as
  proposed; don't invent a stack or existing components.
- **Existing:** Inspect project guidance, entry points, dependencies, storage,
  integrations, and deployment configuration. Avoid secrets and generated files.
  Save a small evidence-based map and show a concise flow with unknowns. Then ask
  Codebase familiarity (`New` / `A little experience` / `Know it well`), followed by
  learning scope (`Whole system` / `Parts we touch` / `A mix`), in separate questions.
- **Known:** Ask architecture familiarity if unknown. Inspect enough to maintain the
  map, without unnecessary introductory teaching.

Then the remaining project-only questions, each only if unknown: the stack and
its familiarity (per-technology details accepted in free text; defer while no
stack is chosen), and an optional project goal — for a beginner starting a new
project you may default it to understanding this project end to end; skip the
question when the overall goal in `learner.md` already covers this project. Do
not re-ask the global experience or the overall goal here.

If they customize preferences for this project, write the overriding
`Checkpoint frequency`, `Question style` and `Implementation style` lines into
the project `profile.md`; otherwise do not write those lines — the global ones
apply unchanged.

`Domain` is a project-level line naming what they are building in —
`software development` by default for software, or their own words (`fiction
writing`, `music`, a board game); it drives the vocabulary, not the learning
subject. Ask it as free text, never as a picker and never as a blocker: accept
any wording, and use `software development` when they skip it or when
`Building:` already says it unmistakably (a novel, an album, a roguelike). Save
the answer as the `Domain` line of the project `profile.md`; they can change it
later in chat. When the answer is not software development, read the package's
`../../reference/domain-lexicon.md` before the first checkpoint and create
`domain-map.md` as described in state-templates.md. The checkpoint names, the
`compagnon_question` contract, the gate and the validation loop stay as they are.

If they want to skip setup, use defaults, mark unknown answers `Not specified`, and
proceed. Create `.compagnon/` if it doesn't exist yet (at the Git root, or the current
directory without Git), save the known answers there with state-templates.md, and keep
`Onboarding: incomplete` plus a short Remaining onboarding list between turns. Mark
complete when ready. Self-reported experience isn't demonstrated understanding.
Summarize preferences in one sentence, then begin the build task with the learning
loop in behavior.md.
