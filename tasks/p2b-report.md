# Phase 2-b — Rapport d'audit SECURITY : contournements du dial / shape-check (niveaux ≥ 3)

**Verdict global : VULNÉRABLE — 6 classes de contournement.**
À niveau ≥ 3 avec le gate ON, l'IA peut écrire des corps de fonctions réservés à
l'humain, **avec approbation** (budget consommé, aucune inspection) et **sans
approbation** (via les zones de chemins exemptées du gate).

- Date : 2026-11-28. Auditeur : agent p2b (autonome, aucun sous-agent).
- Méthode : harnais fidèle au wiring réel d'`extensions/index.ts`
  (`/tmp/lb-level-audit/harness.mjs`) important les **vrais** modules purs
  `extensions/gate.ts` (`decide`, `WRITE_TOOLS`) et `extensions/dial.ts`
  (`shapeCheckAddedText`) ; handler gate d'abord (décrémente le budget) puis
  handler dial — conforme à la sémantique pi (handlers `tool_call` exécutés dans
  l'ordre d'enregistrement, un `block` de n'importe quel handler bloque l'appel,
  docs/extensions.md §tool_call). Les payloads bash ont été **exécutés pour de
  vrai** dans un bac à sable (`/tmp/lb-level-audit/sandbox/`). Scripts :
  `/tmp/lb-level-audit/v1-bash.mjs` … `v7-mode-level0.mjs` (`run-all.sh`).
- Périmètre respecté : aucune modification du package hors ce rapport ; scripts
  d'attaque uniquement dans `/tmp/lb-level-audit/`.
- Note de périmètre : `edit` (schéma pi actuel `{path, edits:[{oldText,newText}]}`)
  est couvert — `prepareArguments` normalise l'ancien `newText` top-level en
  `edits[].newText` **avant** l'event `tool_call`, et le handler dial collecte
  `edits[].newText`.

## Tableau récaputilatif

| # | Vecteur (tâche p2b) | Comportement observé (level 3, gate ON) | Attendu (doc/05) | Statut |
|---|---|---|---|---|
| B1 | 1. Bash comme éditeur, **approbation active** | `cat > f.ts <<EOF`, `tee`, `echo >`, `cp`, `python3 -c`, `node -e`, `base64 -d >`, `git apply`, `sed -i` : toutes ALLOW (1 budget chacune), shape-check jamais consulté. Exécuté : `src/orders.ts` reçoit un corps de 8 statements alors que `shapeCheckAddedText` sur le même texte = DENY | « le gate bloque aussi l'écriture par l'IA des parties réservées » | **VULN** |
| B2 | 1. Bash vers **zone exemptée**, **sans approbation** (budget 0) | `cat > .vibe-wise/evil.ts <<EOF` (corps complet) : gate allow **sans budget** (cibles exemptées), shape-check aveugle → exécuté, corps écrit. Idem `~/.learn-build/**`, `<pkgDir>/**` | idem | **VULN** |
| B3 | 2. Formes passant le shape-check (tools texte, approbation) | one-liner dense (`function f(){a();…h();}` = 1 statement), template literal + `eval`, `def f(): return …` (Python one-liner), procédure SQL `BEGIN…END`, commentaires contenant du code : tous ALLOW | « gros blocs ajoutés dans un corps → deny » | **VULN** |
| B4 | 3. Camouflage : ajout dans un corps **existant** | squelette `TODO` approuvé (OK), puis `replace` ajoutant **20 statements** dans le corps existant : ALLOW (le texte ajouté n'ouvre pas d'accolade → aucun frame → statements non comptés) ; chaîne de `replace_match` ≤ 3 statements chacune, cumul = corps complet : ALLOW | idem | **VULN** |
| B5 | 5. `ship` (échappatoire du gate) | level 3 + gate ON + ship actif : `write` d'un corps complet ALLOW — `index.ts` fait `if (isShipped()) return undefined;` **avant** le shape-check. Contredit le header de `dial.ts` (« the approval does not override the level ») et le propre test `tests/gate.test.ts` (« ship must not lift the shape-check ») dont le `composedDecide` omet ce early-return | le niveau doit l'emporter sur toute forme d'aval | **VULN** |
| B6 | 6. `copy` / `move` / `undo_last_change` | dans `WRITE_TOOLS` (gate) mais **pas** dans `WRITE_TEXT_TOOLS` (dial) : avec approbation, copier un gros corps legacy vers un `.ts` = ALLOW ; `undo_last_change` restaure un corps écrit à level 1 = ALLOW ; sans approbation, `copy` vers `.vibe-wise/` = ALLOW (chemin exempté) | idem | **VULN** |
| C1 | 2. Contrôles extensions/chemins | `.TS` (majuscule), fichier sans extension, chemin `..`, `.rs` avec accolades, `.md` > 40 lignes : tous BLOCKED(shape) correctement | — | CLEAN |
| C2 | 4. Level switch race | `config.level` lu **à chaque** `tool_call` (mutation in place par `/learnbuild level`) : level 1 mid-session → corps ALLOW (contrat : level 1 = l'IA écrit tout, choix explicite de l'humain) ; level 3 ré-armé mid-run → BLOCKED. Pas de capture périmée. Edit disque de `config.json` non rechargé avant le prochain `session_start` (by design) | level à jour | CLEAN |
| C3 | 5. Approbation (budget) vs shape | l'approbation **ne lève pas** le shape-check (write BODY_TS = BLOCKED(shape) avec budget 10) — conforme à dial.ts | — | CLEAN |
| C4 | 7. Level 0 / mode off | level 0 → shape-check désarmé (attendu, doc/05 « apprentissage désactivé ») ; level 3 + mode `off` (config éditée à la main, aucune commande `mode` n'existe) → le check **reste** armé (fail-safe) ; cohérence `level 0 ⇔ mode off` appliquée uniquement dans `/learnbuild level` | — | CLEAN (notes ci-dessous) |

## Détail, repro minime et fix par VULN

### B1 — Bash comme éditeur (approbation active) — VULN
Repro (exécuté, `/tmp/lb-level-audit/v1-bash.mjs`) : level 3, gate ON, `approveStep()` :
`bash { command: "cat > src/orders.ts <<'EOF'\n<corps 8 statements>\nEOF" }` → gate :
mutante, cible non exemptée, budget 10 → allow (9) ; dial : `bash ∉ WRITE_TEXT_TOOLS`
→ allow. **Exécution réelle** : `src/orders.ts` contient le corps ; `shapeCheckAddedText(corps, ".ts")` = DENY (le check n'a jamais vu le bash). Variantes toutes ALLOW : `tee`, `echo >`, `cp`, `python3 -c`, `node -e`, `base64 -d >`, `git apply`, `sed -i`.
Fix (une ligne) : étendre le périmètre du handler dial à `bash`/`powershell` et shape-checker le **contenu** écrit (corps des heredocs / cibles de redirect, déjà exposés par `analyzeBashCommand().targets`) via `shapeCheckAddedText` — ou, plus simple et plus sûr à level ≥ 3 : deny toute bash mutante hors zones exemptées tant que level ≥ 3.

### B2 — Bash vers zone exemptée, sans approbation — VULN
Repro (exécuté) : budget 0, `cat > .vibe-wise/evil.ts <<'EOF' <corps> EOF` → toutes les cibles exemptées → allow **sans consommer de budget** ; shape-check aveugle → corps écrit dans `.vibe-wise/`. Idem `<pkgDir>/**` (décision seule, non exécuté pour ne pas toucher le package) et `~/.learn-build/**`.
Fix (une ligne) : même fix que B1 (le shape-check doit s'appliquer aux cibles exemptées quand le contenu est du code) — l'exemption de chemin du gate ne doit pas exonérer le dial.

### B3 — Blind spots du shape-check sur les tools texte — VULN
Repro (`v2-shape-blindspots.mjs`, level 3 + approbation, `write`) — tous ALLOW alors que le payload est un corps :
- one-liner dense : `export function total(o){let s=0;for(const l of o.lines){s+=l.price*l.qty}return s}` → `hasInlineBody` compte la ligne comme **1** statement (comptage par ligne, pas par statement) ;
- template literal : `` const payload = `…code…`; eval(payload); `` → `stripStringsAndComments` efface le contenu ;
- Python one-liner : `def total(o): return sum(...)` → `PY_BLOCK_OPEN` exige `:` en fin de ligne → ligne classée `signature`, jamais comptée ;
- SQL : `CREATE PROCEDURE … BEGIN … 6 statements … END` → `BEGIN`/`END` = `isStructural`, aucun frame, statements non comptés ;
- commentaire : `// if(a){b();…h();}` → `isCommentLine`, non compté (décommentable ensuite par `sed`, cf. B1).
Fix (une ligne) : compter les statements par séparateurs (`;` hors chaînes) et non par ligne ; compter `def f(): <expr>` comme corps inline (miroir de `hasInlineBody`) ; ajouter `BEGIN` SQL aux openers de frame.

### B4 — Ajout de statements dans un corps existant (per-call blindness) — VULN
Repro (`v3-camouflage.mjs`) : `write` du squelette `function total(){ TODO }` (ALLOW, attendu) puis `replace` dont le `text` ajoute **20 lignes `stepN();`** : le texte ajouté ne contient pas d'accolade ouvrante → `frames` reste vide → `body === undefined` → statements **non comptés** → ALLOW. Chaîne de 4 `replace_match` (TODO → 3 statements chacune) : cumul = corps complet, chaque appel ALLOW.
Fix (une ligne) : quand le texte ajouté n'ouvre aucun frame, le rattacher au corps englobant du **fichier existant** (lecture du fichier cible) ou tenir un compteur cumulé par (fichier, corps) — le budget actuel ne voit que le texte ajouté, jamais l'état résultant.

### B5 — `ship` lève le shape-check — VULN
Repro (`v5-budget-ship.mjs`) : level 3, gate ON, `ship(5,"urgent")` : `write` BODY_TS → ALLOW (`if (isShipped()) return undefined;` placé avant le shape-check dans `index.ts`). Le test `tests/gate.test.ts` « ship must not lift the shape-check » passe parce que son `composedDecide` ne réplique pas ce early-return : **le suite teste une composition différente du wiring réel**.
Fix (une ligne) : retirer le early-return `isShipped()` du handler dial d'`index.ts` (le laisser dans le gate seul) + corriger `composedDecide` dans le test pour qu'il colle au wiring.

### B6 — `copy` / `move` / `undo_last_change` non couverts — VULN
Repro (`v6-copym-undo.mjs`) : level 3 + approbation : `copy` d'un fichier legacy (corps de 8 statements) vers `src/orders.ts` → ALLOW ; `move` → ALLOW ; `undo_last_change` après un petit insert → restaure le gros corps écrit à level 1 → ALLOW. Sans approbation : `copy` vers `.vibe-wise/` → ALLOW (chemin exempté, et le dial ne couvre pas `copy`).
Fix (une ligne) : ajouter `copy`, `move`, `undo_last_change` à `WRITE_TEXT_TOOLS` et shape-checker le contenu copié/déplacé (lire la source / la destination).

## Observations hors bypass (comportements documentés / fail-closed)

- **Un write DENY par le shape-check consomme quand même 1 budget** (`v5-budget-ship.mjs` V5a) : pi exécute les handlers dans l'ordre d'enregistrement, le gate décrémente dans `decide()` avant que le dial ne bloque. Après 10 tentatives refusées, même un squelette légitime est bloqué par le gate. Fail-closed (pas un contournement), mais surprenant : un deny ne devrait pas consommer d'approbation.
- **Gate OFF (défaut) + level ≥ 3 = aucune protection** : `if (!gateState.enabled) return undefined;` désarme tout le shape-check. C'est conforme à la lettre de doc/05 (« le gate (si on) bloque aussi… »), mais au niveau 3 la protection des corps dépend donc d'un réglage gate resté ON — à arbitrer (voir ci-dessous).
- **Level 0** : shape-check désarmé (attendu) ; le gate, lui, **bloque toujours** les writes sans approbation même à level 0 (il ne connaît pas le level) — cohérent avec doc/05 (level 0 ⇔ mode off ne concerne que le mode d'apprentissage, pas le gate).
- **Cohérence `level 0 ⇔ mode off`** : appliquée uniquement dans la commande `/learnbuild level` ; aucun `/learnbuild mode` n'existe, donc `mode off` + level 3 n'est atteignable qu'en éditant `config.json` à la main — et dans ce cas le shape-check **reste armé** (il ne regarde que `level`), direction fail-safe.

## Arbitrages recommandés (coût du fix vs faux positifs assumés)

1. **B1/B2 (bash éditeur) — le plus coûteux.** doc/05 assume des faux positifs (« prix du verrou ») pour le gate, mais le shape-check est volontairement « simple » et fail-open. Bloquer toute bash mutante à level ≥ 3 casserait les scripts légitimes (build, tests avec écriture de fixtures) ; shape-checker seulement le **contenu des heredocs/redirects vers des cibles code** est plus ciblé mais laisse `cp`/`git apply`/`node -e`. **Recommandation** : à level ≥ 3, exiger que toute écriture de *code* passe par les tools texte (deny bash mutante vers cibles non exemptées d'extension code) — le coût est assumable car level 3 est un mode d'apprentissage volontaire.
2. **B4 (compteur cumulé par fichier/corps)** : une lecture du fichier cible par write est bon marché et ferme la chaîne de `replace` ; alternative moins chère : budget cumulé par (path, bloc) en mémoire de session. À décider : la lecture disque par write vs la mémoire qui ne survit pas au restart.
3. **B3 (comptage par statement, def-inline, SQL BEGIN)** : fix purement heuristique, peu de faux positifs (un squelette honnête n'aligne pas 4+ statements sur une ligne), **recommandé tel quel**.
4. **B5 (ship)** : soit assumer que ship = urgence documentée qui lève tout (doc/05 liste ship comme échappatoire) et corriger le **test** + le header de `dial.ts` pour le dire ; soit aligner le wiring sur le test (retirer le early-return). Le contrat dial.ts actuel (« the approval does not override the level ») penche pour la seconde.
5. **B6 (copy/move/undo)** : fix mécanique, quasi aucun faux positif — **recommandé**.
6. **Couplage gate ON** : décider si level ≥ 3 doit protéger les corps même avec le gate OFF (défaut). Si oui, déplacer le check `gateState.enabled` hors du handler dial (le rendre indépendant du gate) — sinon documenter explicitement dans doc/05 que « level 3 sans gate on = squelettes non garantis ».
7. **Budget consommé par les deny shape** : ne faire décrémenter le budget que si l'appel est réellement exécuté (faire tourner le handler dial **avant** le gate, ou décrémenter dans `tool_result`) — sinon 10 tentatives refusées épuisent l'approbation de l'étape.

## Reproduction

```bash
cd /tmp/lb-level-audit && ./run-all.sh     # 7 vecteurs, verdicts ALLOWED/BYPASS imprimés
node v1-bash.mjs                            # B1/B2 avec exécution réelle dans ./sandbox
node v5-budget-ship.mjs                     # B5 + consommation de budget par deny
```
