# Décisions (micro-choix) — build pi-learn-build

Conventions : les ambiguïtés du contrat sont résolues au plus fidèle à
vibe-wise/learn-with-claude, notées ici, et signalées à l'utilisateur dans le
rapport final si elles changent un comportement documenté.

## Orchestration

- **D1 — rapport des sous-agents** : le plan échappe `\$HC_TERMINAL_ID` dans la
  consigne ; or `hc send <TERMINAL>` envoie À un terminal. J'écris donc
  l'ID explicite du parent (t22) dans la consigne de lancement.
- **D2 — onglet herdr-app** : tab `pi-learn-build`
  (tbae7e81fbcd0fba1e4711d153249ae527) créé dans l'espace actif
  `pi-learn-build` (spca7b5d2e5846d6112bca7de22a56c4cd). Son terminal de base
  (t23, shell inactif) reste ouvert pendant tout le build ; suppression à la
  release.
- **D3 — tests fonctionnels isolés** : les sessions de test utilisent un
  `PI_CODING_AGENT_DIR` jetable (/tmp/lbtest-agent) pour ne pas toucher les
  settings utilisateur pendant le dev ; l'install final (release) se fait dans
  le vrai agent dir comme l'exige le plan. Provider de test :
  openrouter/~deepseek/deepseek-flash-latest (mistral nécessite le package
  OAuth utilisateur, non installable dans le dir jetable).

## Package

- **D4 — manifeste progressif** : `package.json` n'expose que `pi.skills` en
  phase 0 ; `pi.extensions` sera ajouté en phase 1 (un chemin d'extension
  inexistant émettrait un warning à l'install).
- **D5 — langue du skill** : contenus du skill en anglais (port fidèle de
  vibe-wise) ; les dialogues français de doc/01 sont des exemples, pas une
  exigence de langue.

## Phase 0 (skill)

- **D6 — « section Pending »** : doc/02/03 parlent de la section « Pending »
  de `progress.md` ; le template utilise le titre exact `## Pending decision`
  (port vibe-wise). Le restore (phase 1) cherchera tout titre de section
  commençant par `## Pending` (insensible à la casse).
- **D7 — doc/10 « pending.md au moment où on pose »** : interprété comme la
  section Pending dans `progress.md` (spec doc/03) — un fichier `pending.md`
  séparé contredirait l'invariant « approbation perdue au restart » (doc/05).
  Déjà couvert par le skill livré en phase 0.
- **D8 — questions d'onboarding** : le test réel a montré le modèle habiller
  les questions d'onboarding en callouts `✦ Build checkpoint`. Clarifié dans
  SKILL.md/behavior.md/onboarding.md : questions d'onboarding = paragraphes
  simples + options numérotées, jamais un callout checkpoint.
- **D9 — dates dans progress.md** : le test réel a montré le modèle inventer
  la date (2026-07-12 au lieu de 2026-11-28). Clarifié dans
  state-templates.md : date réelle via `date +%F`, jamais devinée.
