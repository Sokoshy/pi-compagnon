# Phase 0 — Rapport (skill `learn-build`)

Statut : **livré et auto-vérifié**. Aucun sous-agent lancé, aucune écriture hors du repo
(à l'exception de ce rapport, comme prévu).

## Livrables

| Fichier | Rôle |
|---|---|
| `skills/learn-build/SKILL.md` | Port de `skills/learn/SKILL.md` : frontmatter `name: learn-build` + `disable-model-invocation: true`, outils pi (`read`/`fffind`/`grep`), questions texte à options numérotées, bloc « Locate state » tel quel, restore manuel explicite, cadence trivial/small/real, périmètre phase 0 (pas de dashboard). |
| `skills/learn-build/behavior.md` | Port fidèle des règles pédagogiques (6 sections, mêmes règles que `doc/02` §Règles de comportement), mêmes adaptations d'outils + format de callouts `✦ <Type> : <description>`. |
| `skills/learn-build/onboarding.md` | Port de l'onboarding en 6 étapes (`doc/03` §Onboarding) : New/Existing/Known (+ sous-questions), expérience, stack, objectif par défaut, `Use defaults`/`Customize`, skip → `Not specified`. |
| `skills/learn-build/state-templates.md` | 3 templates (`profile.md`, `progress.md`, `project-map.md`) + règles : statuts non formatés en haut, mise à jour en place, journal daté `YYYY-MM-DD · status · decision`, section `## Pending decision` écrite au moment du checkpoint, questions ratées/réparées, leçons terminées. |
| `package.json` | Exactement le manifeste demandé ; `pi.skills: ["./skills"]`, **pas** de `pi.extensions`. |
| `LICENSE` | MIT, `Copyright (c) 2026 Sokoshy` + section third-party (3 sources, titulaires, renvoi aux notices). |
| `THIRD-PARTY-NOTICES.md` | Notices MIT complètes des 3 sources (texte exact), avec ce qui est porté / ce qui arrive plus tard. |

## Vérifications effectuées

1. **Port fidèle du bloc « Locate state »** : `diff` caractère à caractère contre
   `/tmp/vw/skills/learn/SKILL.md` → identique (seul ajout : 4 lignes d'indication
   `fffind`, hors du bloc). Couvre `.git` dossier **ou** fichier worktree, préférence
   `.vibe-wise/`, premier candidat même invalide, sans Git = dossier courant only,
   refus des symlinks, legacy `.sensible-vibes/` en place.
2. **Règles clés présentes** (vérifiées par grep ciblé) : approche d'abord + attente,
   hésitation ≠ coincé, options seulement si demandé/coincé, concept ↔ question de
   design laissée ouverte, checkpoint en attente ≠ approbation, triades
   requis/expliqué/démontré et proposé/confirmé/implémenté, raisonnement en texte libre,
   résumé avant les options, permissions inchangées, skip explicite, jamais de blocage
   du build, recap ≤ 3 lignes.
3. **Licences** : les 3 blocs MIT de `THIRD-PARTY-NOTICES.md` sont **identiques octet
   pour octet** aux `LICENSE` de `/tmp/vw`, `/tmp/sk`, `/tmp/lwc` (comparaison
   programmatique après normalisation des fins de ligne).
4. **Chargement réel par pi** (sans appel modèle) : `pi install` dans un
   `PI_CODING_AGENT_DIR` jetable → installé sans warning, `pi list` l'affiche ; puis
   `pi --mode rpc` + `get_commands` → `skill:learn-build` présent, `source: skill`,
   `origin: package`, chemin `skills/learn-build/SKILL.md`, description intacte.
   Dossiers temporaires supprimés après le test.
5. **Hygiène** : frontmatter valide (`name` conforme, description 438 caractères < 1024,
   `disable-model-invocation: true`), liens relatifs résolus, fences équilibrées, pas de
   whitespace final, newline final partout, aucune référence `codex`/`Codex`/
   `AskUserQuestion`/`picker`, aucune consigne d'utiliser `cat`, aucune dépendance
   externe.
6. **Non-intrusion** : `git status` = seuls les nouveaux fichiers ; `doc/`, `README.md`,
   `tasks/p0-skill.md` inchangés ; `~/.pi/agent/settings.json` non modifié.

## Critères doc/10 §Phase 0

| Critère | État |
|---|---|
| `/skill:learn-build` dans un projet vierge → onboarding complet | Couvert par SKILL.md (pas de profil → lire `onboarding.md`) + onboarding.md (6 étapes, création de `.vibe-wise/`) |
| `.vibe-wise/` créé | Création explicite (Git root, sinon cwd) dans SKILL.md + onboarding.md ; 3 templates |
| Checkpoints Design/Implementation posés en chat | behavior.md : contenu, options `Confirm and continue` / `Implement this step`, résumé avant options, attente explicite |
| Recap ≤ 3 lignes | behavior.md §Presentation and pace |
| Restore **non** automatique | SKILL.md §Resume le dit explicitement + recherche des pending dans **tout** `progress.md` |
| Pas de dashboard | SKILL.md §Scope of this phase ; description = « later phases » |

## Écarts et décisions (assumés, signalés)

1. **Restore manuel** : pas de hook en phase 0 ; le SKILL.md impose la relecture de
   `profile.md`, `project-map.md` et de tout `progress.md` à l'invocation, et rappelle
   qu'une compaction sans pending vérifié impose une relecture.
2. **Pas de `lb_question`** : questions posées en texte, options numérotées 1–4,
   fin de tour + attente ; options numérotées réservées aux confirmations et à
   l'onboarding, Build checkpoint explicitement déclaré question de raisonnement.
3. **Commandes `/learnbuild …`** : citées comme appartenant à l'extension et non
   disponibles ; pause/reprise passent par le chat et `profile.md`.
4. **Section `Revisit` conservée** dans `profile.md` (port fidèle de vibe-wise ; `doc/03`
   ne l'interdit pas et n'exige pas de la retirer).
5. **Format des titres** : `✦ <Type> : <description>` (espace avant le deux-points),
   aligné sur `doc/02` §4, alors que la source vibe-wise écrit `✦ <Type>: <description>`.
6. **Pas de test comportemental avec un modèle** : cela demanderait de lancer une
   session pi (sous-agent interdit). La conformité a donc été vérifiée par couverture
   d'instructions + chargement réel du skill par pi, pas par un dialogue réel.

## Suite (phase 1)

Le manifeste est prêt à recevoir `pi.extensions` quand `extensions/index.ts` existera ;
`behavior.md`/`state-templates.md` décrivent déjà les états (`Learning mode`,
`Onboarding`, `## Pending decision`) que `state.ts` et le restore devront lire.
