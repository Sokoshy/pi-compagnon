# 11 — Sources & crédits

> Spécification v0.1. pi-compagnon est un mix de trois projets MIT, adaptés pour pi. Notices d'origine conservées dans `THIRD-PARTY-NOTICES.md`.

## Ce qu'on prend à qui

| Brique | Source (repo, license, état) | Fichiers d'origine | Adaptation pi |
|---|---|---|---|
| Checkpoints Build/Design/Implementation, règles pédagogiques, onboarding, état `.compagnon/`, reset sécurisé, pending-decisions | **vibe-wise** — github.com/nykooi1/vibe-wise — MIT, 4460 ⭐, actif | `skills/learn/{SKILL,behavior,onboarding,state-templates}.md`, `hooks/session_start.py`, `skills/reset/reset.py` | Outils pi (`read`/`fffind`) ; AskUserQuestion → `compagnon_question` ; hook Python → events pi ; reset → TS |
| Dial 0–5, gate mécanique, `ship`, budget, bash-patterns | **socratiskill** — github.com/VicBa2000/socratiskill — MIT, actif | `scripts/gate-tool.ts`, `data/levels.json` | Polarité inversée (approbation : l'IA écrit par défaut) ; `pi.on("tool_call") → { block: true }` |
| Dashboard web, deck SM-2 global, quiz non bloquants, predict-first, parallèle, capture proactive, invariants anti-fuite | **learn-with-claude** — github.com/babakhalid/learn-with-claude — MIT, 13 tests, 0 dépendance | `mcp/store.js` (~429 l.), `dashboard.html/js` | store → `deck.ts` ; hooks CC → events pi ; dashboard servi in-process (pattern pi-teach) |
| Niveaux de concepts cross-projets | **dérivé** (remplace learn-wiki) | — | `concepts.json` généré du deck (exposed/shaky/solid), zéro wiki manuel |

## Patterns techniques

| Pattern | Source | Usage |
|---|---|---|
| Serveur web in-process loopback | **pi-teach** — github.com/joshrnoll/pi-teach | `server.ts` (bind, lazy start, unref, close) |
| Spawn subagent (`--mode json -p --no-session`) | exemple **subagent** de pi (`examples/extensions/subagent`) | `builder.ts` niveau 2, détection binaire Bun |
| Picker options+descriptions | exemple **question.ts** de pi | `question.ts` TUI |
| Skill + extension dans un même package git | **pi-horka-mentor** (Sokoshy) | structure `package.json` pi |

## Évalués et rejetés

| Candidat | Pourquoi rejeté |
|---|---|
| **learn-wiki** (bytorbix) | Jeune (v0.1, 1 ⭐), CC-only ; son wiki manuel remplacé par `concepts.json` dérivé |
| **chiron**, **ownyourcode**, **learn-by-building**, **wanna-learn** | Philosophie inverse : c'est l'humain qui code (disponible comme niveau 5 du dial, pas comme défaut) |
| **mentor-skill** (alexyc9381) | Verrou dur mais pédagogie pauvre ; l'idée du verrou est reprise via le gate optionnel |
| **dronAIcharya**, **socratiskill en philosophie** | Riches mais CC/Cursor ; socratiskill conservé pour dial+gate uniquement |
| **claude-socratic-plugin**, **spec-kit-colearn**, **powerkit** | Dormants (~7–8 mois), license absente (powerkit), ou sans gate/apprentissage |
| pi natif : **pi-tutor**, **learn-anything**, **pi-teach**, **pi-learn**, **keating**, **pi-learning-agent** | Aucun ne combine « IA écrit + checkpoints + dashboard + non bloquant » ; pi-teach conservé comme pattern serveur seulement |
| **Rex** (superlogical) | Pas un orchestrateur (multiplexeur de terminaux) ; app Linux pas sortie — **oublié** |

## Contexte (pour mémoire)
pi-compagnon remplace **pi-horka-mentor** (github.com/Sokoshy/pi-horka-mentor) : Context7 dur, quiz qui interrompent le LLM, pas de dashboard, mode « l'humain code », pas de mémoire de ce qui a été vu, pas proactif.

Rapports de recherche complets : `~/research/` (README → RESUME-A-Z → spec-v3 → three-way-v2 / merge-design-v2 / orchestrators / portability).
