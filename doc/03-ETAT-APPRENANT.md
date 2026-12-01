# 03 — État de l'apprenant

> Spécification v0.1. Sources : vibe-wise (`SKILL.md`, `state-templates.md`, `hooks/session_start.py`) pour l'état projet ; learn-with-claude pour le deck global.

## Deux emplacements

| Emplacement | Contenu | Portée |
|---|---|---|
| `<projet>/.compagnon/` | `profile.md`, `progress.md`, `project-map.md`, `backups/` | Par projet |
| `~/.compagnon/pi/` | `learner.md` (profil global), `deck.json`, `concepts.json`, `config.json` | **Global (cross-projets, par harnais)** |

L'état global vit dans un sous-dossier par harnais (`pi/` ici, `opencode/` pour OpenCode) : deux
harnais ne partagent plus les mêmes fichiers. Au premier démarrage, `config.json`/`deck.json`/
`concepts.json` sont copiés une seule fois depuis l'ancien `~/.compagnon/` (jamais supprimé,
marqué `.migrated-pi`) ; `.compagnon/` en projet reste partagé (même apprenant, un harnais à la fois).

Deux profils se complètent. Le **profil global** `~/.compagnon/pi/learner.md`
porte l'expérience, l'objectif global et les préférences de l'apprenant : écrit
une seule fois (onboarding global), il est **réutilisé par tous les projets du
harnais**. Le **profil projet** `.compagnon/profile.md` ne porte que la
situation, la stack, le scope d'apprentissage, le `Domain` et l'objectif
projet ; ses valeurs priment sur le contexte global, et ses lignes de
préférence (`Checkpoint frequency`, `Question style`, `Implementation style`)
surchargent celles du global quand elles existent. Le message de restauration
nomme le chemin du profil global avec l'instruction de le lire en premier. Le
reset projet ne touche jamais `learner.md`.

## `.compagnon/profile.md`
Snapshot compact du projet : `Learning mode: active|paused`, `Onboarding: complete|incomplete (+ Remaining list)`, situation, ce qu'on construit, familiarité codebase, stack, scope d'apprentissage, `Domain`, objectif projet optionnel, overrides de préférences optionnels (cadence, style de questions, qui code — sinon celles du global s'appliquent), et une ligne optionnelle `Builder: auto|hc|subagent|external <orchestrateur>` : préférence **par projet** de l'exécuteur des étapes approuvées (voir doc/07 §externe). La première ligne `Builder:` gagne ; valeur invalide → ignorée (config globale). L'expérience, l'objectif global et les préférences par défaut vivent dans `~/.compagnon/pi/learner.md`. Mise à jour en place (pas d'empilement d'historique).

## `.compagnon/progress.md`
Journal des événements d'apprentissage : concepts expliqués, décisions (proposé/confirmé/implémenté + date), **section Pending** (décisions en attente — écrite dès qu'on pose le checkpoint), questions ratées/réparées, leçons terminées. Format daté `YYYY-MM-DD · status · decision`.

## `.compagnon/project-map.md`
Carte du système d'après le code réel : composants, flux principal, frontières données/trust, inconnues (`?`). Mis à jour aux jalons (System check).

## Discovery (port exact de vibe-wise)

1. Depuis le cwd, remonter **jusqu'à la borne `.git`** (dossier **ou fichier** worktree) ; préférer `.compagnon/` sur `.sensible-vibes/` au même niveau ; s'arrêter au premier candidat trouvé (même invalide).
2. Sans Git : ne regarder **que** le dossier courant.
3. Jamais d'état d'un repo parent, d'un autre worktree, ou du dossier du package.
4. Refuser les symlinks (état et fichiers) ; expliquer le problème.
5. Notes legacy `.sensible-vibes/` : utiliser en place, jamais fusionner/déplacer/reset automatiquement.

## Restore (équivalent du hook SessionStart)

- `pi.on("session_start")` (reasons : startup, reload, new, resume, fork) + `session_compact`.
- Si `profile.md` actif → `pi.sendMessage({ customType: "compagnon-restore", display: false })` **sans** déclencher de tour : pointeurs vers les fichiers à lire (jamais d'extraits de notes), « cherche les pending dans tout progress.md », + les concepts `shaky` (max 5) pour pitcher les explications.
- `profile_is_active` : fichier non vide, pas de ligne `Learning mode: paused` ; symlink/non-fichier/illisible/vide → inactif. **Le learning ne doit jamais empêcher une session de coder** : try/catch global, erreurs muettes.

## Pause / resume
`/compagnon pause` → `Learning mode: paused` (plus de checkpoints, l'IA code normalement). `/compagnon resume` → `active`. Restauration auto au restart si actif.

## Reset (port du contrat reset.py, sans Python)

1. **Preview** en lecture seule : projet, dossier d'état, fichiers, jeton d'empreinte (SHA-256 des contenus).
2. **Confirmation obligatoire** via picker (`Cancel` / `Reset learning`) → `Onboarding reset: pending` dans le profil (onboarding repart, réponses post-reset seulement).
3. **Backup complet** dans `.compagnon/backups/reset-<ISO>/` **avant** toute écriture.
4. Re-snapshot : si les notes ont changé depuis la preview → refus, rien perdu.
5. Remplacement atomique par les templates frais. Échec partiel → message avec le chemin du backup.
6. Ne jamais toucher au deck global ni à `concepts.json` (le reset est par projet).

## Onboarding (port de onboarding.md)

Une question à la fois (`compagnon_question`), réutiliser les réponses déjà données, jamais de questionnaire déversé.

1. **« Qu'est-ce qu'on fait ? »** → `New project` / `Existing repo` / `Known project`.
   - *New* : quoi construire ; architecture marquée « proposée ».
   - *Existing* : inspection (entrées, deps, storage, déploiement — pas de secrets) → petite carte basée sur preuves → familiarité (`New` / `A little` / `Know it well`) → scope (`Whole system` / `Parts we touch` / `A mix`).
   - *Known* : familiarité architecture ; maintenir la carte sans enseignement introductif.
2. **Expérience programmation** : Beginner / Intermediate / Advanced.
3. **Familiarité stack** (si stack choisie) : Beginner / Intermediate / Advanced (détails par techno acceptés en texte libre).
4. **Objectif** : débutant + nouveau projet → défaut « comprendre le projet de bout en bout » (ne pas demander) ; sinon demander le focus seulement si pas clair.
5. **Préférences** : `Use defaults` (cadence normale, questions ouvertes, l'IA écrit) ou `Customize` (fréquence Light/Normal/Frequent · style Open-ended/MCQ/Mixed · qui code AI writes/A mix/More hands-on).
6. Skip possible → réponses inconnues = « Not specified », setup immédiat.
7. Résumé en une phrase, puis la tâche de build commence avec la boucle de `01-PARCOURS-SESSION.md`.

Notes dans `.compagnon/` : recommander de l'ignorer dans Git ; ne jamais éditer `.gitignore` sans demande (annoncer l'edit si demandé).
