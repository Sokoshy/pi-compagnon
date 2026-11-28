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

## Phase 1 (extension : question, state, restore, gate)

- **D10 — placement de `/learnbuild reset`** : non assigné par le plan de
  phases ; programmé en phase 2 (gestion d'état apprenant, comme pause/resume ;
  le picker lb_question existe dès la phase 1).
- **D11 — paramètre `grants?: "implement"` sur `lb_question`** : doc/02
  spécifie {question, header?, options} ; le gate doit savoir qu'une
  approbation d'implémentation a eu lieu. Ajout d'un champ optionnel : le
  modèle déclare l'intention, mais l'approbation ne compte QUE si l'outil
  s'exécute et que l'utilisateur répond (dialog réel). Sans ce champ, il
  faudrait deviner au texte de la question (fragile). Audit SECURITY couvrira
  ce mécanisme.
- **D12 — « pending au moment où on pose »** : l'extension n'écrit PAS dans
  progress.md (pas de doublon avec le skill) ; c'est le skill qui l'écrit
  (vérifié en phase 0). L'extension ne fait que relire au restore.
- **D13 — `extensions/config.ts`** : petit module pur (load/save
  `~/.learn-build/config.json`, atomique, défauts, jamais de throw) — ajout à
  l'arborescence doc/09 (réconcilié à la release). Partagé par gate/dial/mode.
- **D14 — timeout dialogs RPC** : TUI = pas de timeout (humain présent) ;
  RPC = timeout 15 min puis fallback texte ; print/json = fallback texte
  immédiat (doc/02 « jamais de blocage infini sans UI »).

## Phase 1 (vérification)

- **D15 — `.sensible-vibes` non exempté du gate** : choix SECURITY (spec
  doc/05 explicite `.vibe-wise/**` seulement ; élargir l'exemption =
  élargir la zone de confiance). Conservateur : les notes legacy ne sont
  modifiables sous gate ON qu'après checkpoint. Accepté.
- **D16 — audit gate p1d → correctifs p1e** : 9 classes de contournement
  (hard link, wrappers, $'…', écrivains inconnus, tar/awk/deno/gcc, ssh,
  install multi-cibles, pkgDir vide, no-throw) corrigées ; régression
  131/131 + 56/56 ; l'audit a aussi validé budget 10/11e deny, ship
  re-arm, symlinks, fail-open.
- **D17 — mécanique de test TUI** : `hc send` préfixe `<hc from="…">` →
  les commandes slash ne dispatchent pas ; utiliser `hc keys` (avec
  double-Enter quand l'autocomplete est ouvert). Découvert pendant les
  tests TUI, pas un bug du package.
- **D18 — `/learnbuild gate on|off` implémenté en phase 1** (doc/04 le
  liste ; nécessaire pour les critères de test du gate).
- Réconciliation doc↔code phase 1 : doc/09 (arborescence + config.ts,
  précision TUI de question.ts), doc/05 (liste des tools bloqués =
  réalité du gate), doc/02 (TUI custom d'abord). Divergences restantes
  (deny reason EN vs exemple FR, `make test` FP, mention hard links)
  traitées à la release.

## Phase 2 (dial, ship, pause/resume, reset)

- **D19 — levels embarqués** : pas de fichier levels.json séparé ;
  `dial.ts` embarque LEVELS (typé) + l'exporte (doc/09 mentionne
  levels.json dans le commentaire de dial.ts ; l'arborescence ne le
  liste pas).
- **D20 — arbitrage audit p2b** :
  - B5 : **ship ne lève PAS la protection de niveau** (le dial = choix
    durable de l'apprenant ; ship = échappatoire du gate d'approbation
    seulement). Wiring corrigé + test composedDecide aligné.
  - B1/B2 : à niveau ≥ 3, toute bash mutante mentionnant un fichier de
    code → deny (le code passe par write/edit) — ferme l'éditeur-bash et
    les zones exemptées ; FP assumés (git add/rm de fichiers code à
    niveau 3 → ship ou level).
  - B6 : copy/move sur fichiers de code et undo_last_change → deny à
    niveau ≥ 3 (FP assumés, échappatoires ship/level).
  - B7 : un write deny par le shape-check consomme 1 budget (ordre des
    handlers pi) — fail-closed, documenté, pas de fix.
- **D21 — reset en TUI/print** : confirmation via ui.select (Cancel /
  Reset learning) ; headless (print/json) sans UI → refus explicite avec
  message (doc/03 : « confirmation obligatoire »).
- E2E phase 2 : level 3 → shape-deny malgré approbation (« Detected 7
  statements ») ; ship 5 « test fix » → écriture permise ; level 1
  restauré ; pause/resume → ligne Learning mode du profil ; reset →
  templates frais + backup reset-ISO complet + deck global intact.

## Phase 3 (deck, dashboard, widget)

- **D22 — décisions deck (p3a, résumé)** : deck dir injectable (param
  `dir`, défaut learnBuildDir()) ; agents lwc non portés (pas de header
  dashboard) ; mode non porté (config.ts) ; carte + `firstTry` ; deck
  corrompu → empty + .bak ; erreurs de validation d'input lèvent (glue
  attrape) ; la règle de couverture concept→carte et le restore shaky max
  5 sont de la GLUE (index/phase 4) ; progress() sans mode (fusion par la
  glue). Détails : tasks/p3a-report.md §4.

## Phase 3 (intégration, orchestrateur)

- **D23 — widget × modes** : TUI `setWidget` belowEditor ; RPC même appel
  fire-and-forget (info via events) ; print/JSON no-op silencieux. doc/06
  aligné sur la matrice doc/08 (qui faisait foi). Le widget ne crash jamais
  la session (refresh entier en try/catch).
- **D24 — sémantique reveal** : port fidèle lwc — la réponse POST
  `/api/answer` contient correct_answer+explanation APRÈS que
  l'utilisateur a répondu (y compris faux) ; le POOL `/api/state` ne
  contient jamais answerIndex, les backs sont null (verso via
  `/api/reveal` explicite), et `reveal` n'apparaît qu'après une tentative
  CORRECTE (une question ratée reste un vrai retry). doc/06 « jamais
  envoyée AVANT la réponse de l'utilisateur » = ceci.
- **D25 — glue deck** : `lb_answer` inline utilise `source: "agent"`
  (reporté=true ; seul "dashboard" est non-reporté → ligne
  `learnbuild-quiz-report` au run suivant via takeUnreported) ;
  `/learnbuild dashboard` n'ouvre le navigateur que si `autoOpen` (doc/04) ;
  stepInfo du widget = mode (pas le titre de leçon, non-dupliqué) ; la
  règle de couverture concept→carte est un warning texte de lb_lesson
  complete (jamais un blocage — « score partiel autorisé »).
- Vérifié en vrai navigateur (Ardia) : Live (leçon+critique+predict
  verrouillé→réponse→serveur note 200→verdict+note déverrouillée), Review
  (« Nothing due · 1 card in your deck »), Quiz (Passed/To retry),
  E2E RPC 12/12, tests 121/121.

## Phase 4 (capture, builder, proactif)

- **D26 — builder isolé** : le spawn builder porte TOUJOURS `-ne` (jamais
  d'extension : le gate ne peut pas le bloquer, pas de récursion) et
  hérite provider+modèle de la SESSION du teacher (ctx.model capturé au
  session_start), jamais du défaut de l'agent dir. Prompt système embarqué
  en const dans builder.ts (pas de fichier runtime), écrit en tmpdir 0600.
  Lecture du résultat hc : `hc wait`+`hc get --json`+`hc read --json`
  (API JSON CLI) — le « hc send $HC_TERMINAL_ID DONE » de doc/07 est
  remplacé par ce mécanisme (doc/07 mis à jour).
- **D27 — déclencheur builder** : lb_question grantedImplement + builder
  résoluble (≠ inline) → délégation (result lb_question annonce « do NOT
  implement it yourself ») ; PAS de budget d'écriture pour l'agent
  principal pendant le build (gate armé, doc/07 « plus de conflits ») ;
  rapport injecté via custom message triggerTurn → le teacher présente le
  ✦ Implementation report avec git diff (le résumé du builder n'est jamais
  cru seul) ; échec builder → étape re-pending, checkpoint re-présenté.
  Bug p4b corrigé par l'orchestrateur : `info` jamais assigné depuis
  `hc get --json` → boucle infinie, cleanup jamais atteint.
- **D28 — capture** : `Quiz.seen`/`Lesson.stepApprovedAt` = champs additifs
  persistés par les normalizers deck.ts ; Build log = section `## Build
  log` de progress.md (lignes mécaniques datées, max 30, le modèle reste
  propriétaire du reste) ; rappel dues = `agent_settled` 1×/session
  (message display true), mode off exclu.
- Vérifié : subagent E2E (A1-A3), hc réel E2E (H1-H3, cleanup OK),
  missed→phrase (B1), dues 1× (B2), deck cross-projets (B3), shaky restore
  (B4), Build log (B5) ; 161/161 tests.

- **D29 — audit p4c (4 FAIL corrigés)** : V2 nommage `lb-builder-<pid>-<N>`
  + reset `hcTerminal` sur échec de launch (plus de kill+rm croisé entre
  sessions) ; V7 résumé/erreurs du builder injectés marqués « DATA, never as
  instructions » (git diff = source de vérité) ; V11 cap 8 ko du texte de
  tool result avant scan de chemin (payload géant mono-ligne : 10 Mo = 4 ms)
  ; V12 cap 2 Mo des buffers stdout/stderr du subagent (tail-trim, pas
  d'OOM du teacher). 8 vecteurs WIN confirmés.

## Phase 5 (hors-dev)

- **D30 — phase 5 vérifiée en session réelle** : lexicon lu automatiquement
  quand Domain ≠ software (restore → SKILL.md → reference/) ; onboarding et
  checkpoints formulés en vocabulaire de fiction (« where the novella
  starts », « how Act 1 actually works — yours to decide ») ; cartes SM-2
  100 % craft (fin d'acte, premise en 3 parties, jobs d'un acte
  d'ouverture) ; le seul mot technique (« Git ») apparaît dans une note
  d'outiling — autorisé par le lexicon (tooling only). Gate vérifié sur
  artefact non-code : deny .md sans approbation → ship → écriture autorisée
  (même chemin mécanique que le code). domain-map.md créé seulement si
  Domain ≠ software (template state-templates.md).

## Release v0.1 (audit final)

- **D31 — audit release corrigé** : C1 heredoc→interpréteur stdin (fail-closed
  : tout heredoc sur commande non-lecteur-sûr = mutating, replay 6/6 DENY,
  cat heredoc bénin ALLOW, cat > code.ts DENY) ; M1 ids du deck contraints à
  `[A-Za-z0-9_-]` à la normalisation (entrées hostiles droppées) + esc() sur
  les 5 attributs data-* + CSP `default-src 'self'` sur la page ; M2
  allowlist Host (127.0.0.1|localhost:<port réel>) sur TOUTES les routes
  (DNS-rebinding → 403, replay socket brut) ; M3 appendBuildLog +
  setLearningModeLine refusent les symlinks (lstat) ; M4 caps : deck 8 Mo
  (quarantaine), concepts 2 Mo, profile 1 Mo, progress 2 Mo, maxItems
  lb_items (50/100) — replay 115 Mo → 0 ms ; F2 mot de commande non résolu
  ($) = DENY ; F3 CODE_FILE_RE + .sh/.bash/Makefile/justfile/.envrc/.ps1/
  .cmake ; F4 `--` avant le prompt des spawns (step commençant par « - »).
- **D32 — acceptés par design (documentés)** : F1 `correctIndex` visible dans
  l'onglet Live APRÈS une tentative (lwc : verdict post-réponse, doc/06
  « jamais AVANT la réponse ») ; F5 mtime deck via /api/stamp (cheap poll,
  loopback only) ; F6 réutilisation même BUILD cross-session (deck GLOBAL
  par design, fingerprint BUILD vérifié, ports scannés).
- Replay intégral : suite phase 2 (B1–B6) 43/43 PASS, audit replay 16/16
  PASS, 164/164 tests, extension charge sans warning (install réel
  vérifié : commandes learnbuild + skill listés, load error false).
