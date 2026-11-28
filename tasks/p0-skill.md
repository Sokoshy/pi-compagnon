# Phase 0 — Porter le skill `learn-build` (depuis vibe-wise)

Tu es le WORKHORSE de l'implémentation de **pi-learn-build**, un package pi
(skill + extension) qui fait apprendre le dev en construisant une vraie app où
**l'IA écrit le code et l'humain conçoit/valide** (checkpoints). Cette phase 0
ne porte QUE le skill : pas d'extension, pas de dashboard.

## Contrat à respecter (extrait)

Lis ces fichiers AVANT d'écrire quoi que ce soit :
1. `README.md` (contrat utilisateur — section « Ce que ça fait » + commandes)
2. `doc/00-VISION.md` (principes directeurs — tu dois les respecter dans le skill)
3. `doc/01-PARCOURS-SESSION.md` (déroulé A→Z d'une session)
4. `doc/02-CHECKPOINTS.md` (règles de comportement des checkpoints — portées telles quelles)
5. `doc/03-ETAT-APPRENANT.md` (discovery, restore, onboarding, état)

## Sources (clone déjà présent)

- `/tmp/vw/skills/learn/SKILL.md`
- `/tmp/vw/skills/learn/behavior.md`
- `/tmp/vw/skills/learn/onboarding.md`
- `/tmp/vw/skills/learn/state-templates.md`
- `/tmp/vw/LICENSE` (MIT, Copyright (c) 2026 Noah Kim)
- Pour référence des crédits : `doc/11-SOURCES-ET-CREDITS.md`

## Livrables (tout dans ce repo, rien en dehors)

### 1. `skills/learn-build/` (port du skill `learn` de vibe-wise)

Porte les 4 fichiers vers `skills/learn-build/` avec ces adaptations
(le reste = port fidèle, les règles pédagogiques de vibe-wise sont portées
telles quelles) :

- **`SKILL.md`** :
  - frontmatter : `name: learn-build`, description adaptée pour pi (cite :
    activer/reprendre le mode apprentissage ; l'humain conçoit et valide,
    l'IA écrit le code ; checkpoints Build/Design/Implementation ; état
    `.vibe-wise/` ; flashcards/dashboard mentionnés comme « bientôt » ou
    omis — le skill seul n'a pas de dashboard), et garde
    `disable-model-invocation: true` (invocation via `/skill:learn-build`).
  - **Supprime** toute référence à `codex.md` / Codex (le fichier
    `codex.md` et `agents/openai.yaml` ne sont PAS portés).
  - **Outils pi** : remplace les instructions d'outils Claude Code par les
    outils pi : `read` (lire des fichiers/guides — jamais `cat` en bash),
    `fffind` (découvrir des fichiers d'état optionnels avant de les lire —
    c'est l'équivalent de Glob), `grep` si besoin. Une absence de
    `.vibe-wise/` est un setup normal, pas une erreur ; ne lance jamais
    `ls` sur un dossier possiblement absent ; garde les lectures de guides
    séparées des vérifications d'état optionnelles.
  - **Questions** : phase 0 = pas encore de tool `lb_question`. Remplace
    AskUserQuestion par : « pose la question en texte avec des options
    numérotées (1–4), termine ton tour et attends la réponse explicite ».
    Les questions de RAISONNEMENT restent du texte libre en chat ; les
    options numérotées ne servent qu'aux confirmations et à l'onboarding.
  - **Discovery de l'état** : porte TEL QUEL le bloc « Locate state » de
    vibe-wise (remontée jusqu'à la borne `.git` dossier OU fichier
    worktree, préférence `.vibe-wise/` sur `.sensible-vibes/` au même
    niveau, premier candidat trouvé même invalide, sans Git = dossier
    courant seulement, jamais l'état d'un repo parent/worktree/dossier du
    package, refus des symlinks avec explication, notes legacy
    `.sensible-vibes/` utilisées en place sans jamais fusionner/déplacer
    /reset). Ce bloc doit matcher `doc/03-ETAT-APPRENANT.md` §Discovery.
  - **Restore** : le skill seul n'a PAS de restore automatique (pas
    d'extension) — le SKILL.md doit dire explicitement : à l'invocation,
    si `profile.md` existe → le lire ainsi que `project-map.md`, chercher
    les décisions en attente dans TOUT `progress.md` (un extrait initial
    ne prouve rien), reprendre sans ré-onboarding ; sinon → onboarding.
    Relancer le skill ne reset rien.
  - **Cadence** (doc/01 §Cadence) : trivial → pas de checkpoint, 1 ligne de
    note ; small → checkpoints resserrés, leçon légère ; real → flux
    complet. Modifiable en chat (« plus/moins de checkpoints »), consigné
    dans `profile.md`.
- **`behavior.md`** : port fidèle des règles pédagogiques (elles matchent
  `doc/02-CHECKPOINTS.md` §« Règles de comportement » — vérifie la
  cohérence). Mêmes adaptations d'outils que SKILL.md. Règles clés à
  garantir : l'approche de l'utilisateur d'abord et on ATTEND ; hésiter ≠
  être coincé ; proposer des options seulement si demandé/coincé ;
  expliquer un concept laisse ouverte la question de design ; callouts
  `✦ Concept` / `✦ Why this matters` (format : séparateur, titre gras,
  `✦ <Type> : <description>`, tableaux pour les comparaisons) ; un
  checkpoint en attente n'est JAMAIS une approbation (restart/compaction/
  « continue » ≠ accord) ; sauver uniquement le scope convenu en
  distinguant requis/expliqué/démontré et proposé/confirmé/implémenté ;
  questions de raisonnement en chat texte libre ; écrire le résumé du
  checkpoint dans le chat AVANT les options ; permissions du projet
  inchangées ; un skip explicite respecté pour la tâche en cours ; ne
  jamais bloquer le build sur l'apprentissage.
- **`onboarding.md`** : port avec les 6 étapes de `doc/03` §Onboarding :
  (1) « Qu'est-ce qu'on fait ? » → `New project` / `Existing repo` /
  `Known project` (+ sous-questions par cas : New = quoi construire,
  architecture marquée « proposée » ; Existing = inspection par preuves
  (entrées, deps, storage, déploiement — pas de secrets) → petite carte
  → familiarité (New / A little / Know it well) → scope (Whole system /
  Parts we touch / A mix) ; Known = familiarité architecture, pas
  d'enseignement introductif) ; (2) expérience programmation
  Beginner/Intermediate/Advanced ; (3) familiarité stack si stack
  choisie ; (4) objectif — débutant+nouveau projet → défaut « comprendre
  le projet de bout en bout » sans demander, sinon demander le focus
  seulement si pas clair ; (5) préférences `Use defaults` (cadence
  normale, questions ouvertes, l'IA écrit) ou `Customize` (fréquence
  Light/Normal/Frequent · style Open-ended/MCQ/Mixed · qui code AI
  writes/A mix/More hands-on) ; (6) skip possible → réponses inconnues =
  « Not specified », setup immédiat. Résumé en une phrase, puis la tâche
  de build commence avec la boucle de behavior.md. Une question à la
  fois (options numérotées en texte), réutiliser les réponses déjà
  données, jamais de questionnaire déversé. Recommander d'ignorer
  `.vibe-wise/` dans Git ; ne jamais éditer `.gitignore` sans demande
  (annoncer l'edit si demandé).
- **`state-templates.md`** : les 3 templates + règles : `profile.md`
  (snapshot compact : lignes de statut `Learning mode: active` et
  `Onboarding: complete` non formatées et proches du haut — le hook de
  restauration les lit ; mise à jour en place, jamais d'empilement
  d'historique ; sections Project/Experience/Goals/Preferences/Strong
  Concepts/Developing Concepts), `progress.md` (journal daté
  `YYYY-MM-DD · status · decision` ; concepts expliqués ; décisions
  proposé/confirmé/implémenté ; **section Pending** écrite AU MOMENT où
  on pose un checkpoint — cf. doc/03 ; questions ratées/réparées ;
  leçons terminées), `project-map.md` (composants, flux principal,
  frontières données/trust, inconnues `?`, mis à jour aux jalons).
  Créer seulement ces trois fichiers ; remplacer les crochets par des
  preuves réelles ou « Not specified » ; ne jamais remplacer un état
  existant par un template frais.

### 2. Racine du package

- **`package.json`** :
  ```json
  {
    "name": "pi-learn-build",
    "version": "0.1.0",
    "description": "Learn development by building a real app: AI writes the code, you design and validate. Checkpoints, SM-2 deck, dashboard.",
    "keywords": ["pi-package"],
    "license": "MIT",
    "pi": {
      "skills": ["./skills"]
    }
  }
  ```
  (La clé `pi.extensions` viendra en phase 1 — ne la mets PAS maintenant,
  le fichier extensions/index.ts n'existe pas encore et `pi install`
  émettrait un warning.)
- **`LICENSE`** : MIT, `Copyright (c) 2026 Sokoshy`, avec les mentions
  supplémentaires requises par les licences des sources portées (voir
  THIRD-PARTY-NOTICES.md).
- **`THIRD-PARTY-NOTICES.md`** : notices MIT des trois sources, même si
  seules vibe-wise est portée en phase 0 (les deux autres arrivent aux
  phases 2–3) :
  - vibe-wise — https://github.com/nykooi1/vibe-wise — MIT — Copyright (c) 2026 Noah Kim
  - socratiskill — https://github.com/VicBa2000/socratiskill — MIT
  - learn-with-claude — https://github.com/babakhalid/learn-with-claude — MIT
  (Reproduis le texte de licence MIT exact de chaque source, avec son
  titulaire de copyright ; pour socratiskill et learn-with-claude, lis
  leurs LICENSE dans /tmp/sk/LICENSE et /tmp/lwc/LICENSE.)

## Interdits absolus

- Aucune dépendance externe (pas de Context7, pas de Python, pas de MCP,
  pas de service distant). Le skill = markdown pur.
- Ne modifie RIEN en dehors de
  `/home/sokoslay/Documents/Projects/Pi/Plugins/pi-learn-build/`.
- Ne touche pas à `doc/`, `README.md` ni `tasks/` (la réconciliation doc
  est faite par l'orchestrateur).
- Pas de sous-agents, pas de `hc` : tu écris les fichiers directement.
- Réponse attendue en français ; contenus du skill en anglais (port fidèle).

## Critères d'acceptation (doc/10 §Phase 0)

`/skill:learn-build` dans un projet vierge → onboarding complet,
`.vibe-wise/` créé, checkpoints Design/Implementation posés en chat,
recap ≤ 3 lignes. Restore NON automatique (pas d'extension), pas de
dashboard. Vérifie ton travail : relis chaque fichier livré face aux
critères ci-dessus avant de rapporter.

## Rapport

Quand tout est écrit et auto-vérifié, rapporte via :
`hc send t22 "phase 0: <liste des fichiers livrés> + <écarts éventuels>"`
(Longue sortie : écris-la dans `tasks/p0-report.md` et envoie le chemin.)
