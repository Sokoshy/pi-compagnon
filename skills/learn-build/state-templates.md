# Local state templates

Create only these three files in the chosen project's `.vibe-wise/`, or its existing
legacy `.sensible-vibes/` when resuming. Use the directory selected by SKILL.md.
Replace bracketed values with actual evidence or "Not specified." Keep the two
status lines unformatted and near the top; the restore step reads them.
Do not replace existing state with a fresh template.

## profile.md

```markdown
# Learner Profile

Learning mode: active
Onboarding: complete

## Project
Situation: [New / Existing / Known]
Building: [project purpose]
Codebase familiarity: [answer]
Learning scope: [entire system / parts we touch / mixed]

## Experience
Overall programming: [Beginner / Intermediate / Advanced, or Not specified]
Stack familiarity: [per-technology levels if given; otherwise Not specified]

## Goals
Primary: [answer]
Capability goal: [optional answer]

## Preferences
Checkpoint frequency: Normal
Question style: Open-ended
Implementation style: AI writes code

## Strong Concepts
No demonstrated understanding recorded yet.

## Developing Concepts
None recorded yet.

## Revisit
None recorded yet.
```

While onboarding is incomplete, write `Onboarding: incomplete` and one short
`Remaining onboarding: [questions still open]` line directly under the status lines;
remove both the list and the marker when setup completes. `Learning mode` is
`active` or `paused` and nothing else on that line.

Keep the profile a compact snapshot of the current state: update entries in place,
consolidate repeats, and never append a history. Understanding that belongs to a
learning event goes in `progress.md`, not here. Moving a concept into Strong
Concepts or Developing Concepts must follow demonstrated evidence, not self-report.

## progress.md

```markdown
# Learning Progress

No learning events recorded yet.
```

As learning occurs, add a `## Topic` with concise bullets under Introduced,
Demonstrated understanding, and Needs reinforcement. Record reasoning evidence,
not quotations of a whole exchange. Product preferences establish requirements;
they aren't evidence of engineering understanding. Keep learner-proposed reasoning
distinct from concepts the AI explained. Consolidate repeated entries. Keep each
topic independently readable so it can be loaded without the whole file.

Use the real current date on every dated line — check it with `date +%F` in a
shell command rather than guessing it; wrong dates break the timeline of
decisions, repairs, and reviews.

- Decision: one dated line `YYYY-MM-DD · status · decision`, where status is
  `proposed`, `confirmed`, or `implemented`. Label additions the AI proposed as the
  AI's and mark who proposed the design. Proposals are not decisions until confirmed,
  and confirmed is not implemented.
- Missed question: `YYYY-MM-DD · missed` then the question in one line; when the
  learner gets it right later, add `YYYY-MM-DD · repaired` for the same question.
- Completed lesson: `YYYY-MM-DD · lesson complete` then the topic and what it
  covered in one line.
- Trivial task with no checkpoint and no lesson: one dated line is enough
  (`YYYY-MM-DD · implemented` + what changed).

While waiting on a checkpoint, keep a short section headed exactly
`## Pending decision`, not in a topic, with the proposed approach and what reply is
awaited. Include the checkpoint's decision name and stage: awaiting reasoning,
choice confirmation, or implementation approval. Write it as soon as the checkpoint
is posed, not after the answer. Remove it once resolved: record the outcome in the
map as chosen or implemented, labeling approved additions as the AI's, and any
reasoning evidence in its topic. Don't move the pending text into a topic; update
entries the outcome supersedes. Record confirmed choices in the map without claiming
they are implemented. Keep any proposed coding scope explicit.
Confirmation covers only the proposal presented. Don't append unmentioned fields,
behaviors, rejected alternatives, or reasons to the chosen design. Mark unresolved
details unknown and the AI's suggestions proposed; never attribute them to the learner.

## project-map.md

```markdown
# Project Map

## Purpose
[What this software does.]

## Requirements
[User needs and constraints. These do not automatically settle technical choices.]

## Components
[Components, responsibilities, and supporting file paths.]

## Main Flow
[Compact text diagram with labeled arrows. Mark unknowns and distinguish proposed,
chosen, and implemented components. Reflect the learner's model refined together,
or verified existing code; don't fill missing relationships with assumed designs.]

## Data and Trust Boundaries
[Storage, ownership, auth, external services; unknown when unverified.]

## Build and Deployment
[Commands and configuration paths verified in the repository.]

## Unknowns
[Unresolved technical choices and what needs inspection, including relevant stack,
storage location/model, data structures, interfaces, and deployment choices.]
```

Update the map at milestones (a System check, a confirmed design, a completed
implementation) and whenever the learner's model changes. Mark anything not
verified in the repository as `?` instead of guessing. Keep proposed, chosen, and
implemented state distinguishable, and never silently promote one to another.
