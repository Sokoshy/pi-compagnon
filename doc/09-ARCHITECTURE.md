# 09 — Architecture du package

> Spécification v0.1. Zéro dépendance externe (TypeBox et l'API pi sont fournies par l'hôte ; le dashboard est HTML+fetch pur).

## Arborescence

```
pi-compagnon/
├── package.json            # { "name": "pi-compagnon", "pi": { "extensions": ["./extensions/index.ts"], "skills": ["./skills"] } }
├── README.md
├── LICENSE + THIRD-PARTY-NOTICES.md   # MIT ; notices vibe-wise / socratiskill / learn-with-claude
├── skills/
│   ├── compagnon/                  # SKILL.md + behavior.md + onboarding.md + state-templates.md
│   │                                 #   (port vibe-wise, outils pi, compagnon_question)
│   └── compagnon-review/SKILL.md   # review SM-2 en chat (mode inline)
├── reference/
│   └── domain-lexicon.md  # traduction dev→domaine (Domain ≠ software) : mots, checkpoints, deck
├── extensions/
│   ├── index.ts            # point d'entrée : tools, events, commandes
│   ├── state.ts            # discovery .compagnon/ + profile_is_active (port session_start.py, PUR, testé)
│   ├── restore.ts          # construction du message de restauration (pointeurs uniquement)
│   ├── question.ts         # compagnon_question : composant custom TUI | ui.select dialog JSON (RPC) | texte (print/json)
│   ├── gate.ts             # pi.on("tool_call") → { block: true } + budget + exemptions + ship
│   ├── config.ts           # ~/.compagnon/pi/config.json : défauts, load tolérant, save atomique (PUR)
│   ├── dial.ts             # niveaux 0-5, levels.json, shape-check (niveaux ≥ 3)
│   ├── deck.ts             # port store.js SM-2 (~/.compagnon/pi/deck.json) + concepts.json dérivé (PUR, testé)
│   ├── server.ts           # dashboard HTTP in-process 127.0.0.1 (pattern pi-teach)
│   ├── widget.ts           # setWidget TUI : progrès + cartes dues + URL (no-op hors TUI)
│   ├── capture.ts          # turn_end → progress.md + deck + concepts.json (capture proactive)
│   ├── builder.ts          # adaptateur : hc (labels herdr.* optionnels) → subagent spawn → inline
│   ├── capture.ts          # turn_end → progress.md (Build log) + deck (mutations, quiz vus, validé) + concepts.json
│   └── (prompt compagnon-builder embarqué en const dans builder.ts, pas de fichier runtime)
├── dashboard/
│   └── dashboard.html      # page unique : Live / Review / Quiz / Lessons / Progress (port lwc)
└── tests/
    ├── state.test.ts       # port des tests session_start.py (git root, worktree, legacy, symlinks, vide)
    ├── reset.test.ts       # port des tests reset.py (empreinte, backup, échec partiel)
    ├── deck.test.ts        # port learn.test.js lwc (SM-2, lapse, takeUnreported) + concepts dérivation
    ├── gate.test.ts        # niveaux × outils × bash patterns
    └── widget.test.ts      # statusWidgetLines purs (RPC-safe)
```

## Modules purs vs glue
`state.ts`, `deck.ts`, `dial.ts` (données), `reset` : **purs** (aucune import pi) → testables `node --test`. La glue pi reste dans `index.ts` + fichiers dédiés (pattern mentor-lib/mentor de pi-horka-mentor).

## Tools enregistrés (tous `exposure: "model-only"`, `executionMode: "sequential"`)

| Tool | Rôle |
|---|---|
| `compagnon_question` | Checkpoints + onboarding (picker/dialog/texte) |
| `compagnon_lesson` | Créer/compléter une leçon (score partiel autorisé) |
| `compagnon_items` | Ajouter notes/quiz/cartes/changes à la leçon |
| `compagnon_answer` | Noter une réponse inline (mode inline) — grading **hors LLM** quand serveur dispo |

## Events écoutés

| Event | Usage |
|---|---|
| `session_start` (startup/reload/new/resume/fork) | Restore du contexte (message invisible, sans tour) + démarrage du serveur dashboard si mode != off (+ auto-open navigateur 1×/session si autoOpen, TUI) |
| `session_before_compact` | customInstructions : préserver les pending ; « compacting is not approval » |
| `session_compact` | Ré-injection du message de restauration |
| `before_agent_start` | Injection `takeUnreported()` (réponses dashboard du run précédent, missed → 1 phrase) |
| `turn_end` | Capture proactive : progress.md (Build log), deck (mutations, quiz vus, étape validée), concepts.json, widget |
| `agent_settled` | Rappel cartes dues 1×/session (une ligne, jamais de quiz lancé) |
| `tool_call` | Gate (deny writes/mutations sans approbation active) |
| `tool_result` | compagnon_question approuvé → budget OU délégation au builder (doc/07) |
| `session_shutdown` | Close du serveur dashboard, cleanup builders |

## Persistance

- Événements pédagogiques durables : fichiers (`.compagnon/`, `~/.compagnon/pi/`) — **la source de vérité**, jamais la mémoire du process.
- `pi.appendEntry("compagnon-progress", …)` éventuel pour le suivi inter-restarts de session (mais re-lu depuis les fichiers à chaque `session_start` — extension stateless).

## Anti-dépendances (à ne JAMAIS introduire)
Context7 obligatoire, Python, MCP requis, service distant, herdr-app/hc requis, parsing d'écran, ACP, repo Agent Skills séparé, build step dashboard (vite/esbuild) — le dashboard reste un fichier HTML statique.
