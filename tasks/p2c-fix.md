# Phase 2-c — Correctifs dial.ts (audit p2b B3/B4) + alignement gate.test.ts (B5)

Tu es le WORKHORSE de **pi-learn-build**. L'audit `tasks/p2b-report.md` a
trouvé des contournements du shape-check ; l'orchestrateur a déjà corrigé
le wiring index.ts (B1/B2/B5/B6). Il te reste les correctifs du MODULE PUR
`dial.ts` (B3 + une partie de B4) et l'alignement du test.

## À lire

1. `tasks/p2b-report.md` sections B3, B4, B5 + « Arbitrages recommandés ».
2. `extensions/dial.ts` en entier.
3. `tests/gate.test.ts` (cherche `composedDecide`).
4. `doc/05-DIAL-ET-GATE.md` (le shape-check reste « simple », fail-open,
   faux positifs assumés).

## Décisions d'arbitrage déjà prises (à respecter)

- **Ship ne lève PAS le shape-check** : le niveau est un choix durable de
  l'apprenant ; ship ne désarme que le gate d'approbation. Le test
  « ship must not lift the shape-check » est CORRECT : c'est le wiring
  d'index.ts qui a été corrigé (l'early-return `isShipped()` retiré du
  handler dial). Si ton `composedDecide` de test modélise le wiring, il doit
  refléter : gate handler (polarité approbation, ship lève CE gate-là)
  PUIS dial handler (shape-check sans exception ship).
- **B4 partiellement couvert** : l'orchestrateur a ajouté copy/move/undo
  en amont ; le cas « replace ajoutant 20 statements dans un corps
  EXISTANT sans ouvrir d'accolade » reste dans dial.ts.

## Correctifs dial.ts (B3 + B4-replace)

1. **Comptage par statement, pas par ligne** : un one-liner dense
   (`function f(){a();b();c();d();}`) doit compter ses statements
   (séparateurs `;` et `{`…`}` hors chaînes de caractères). Garde le
   comptage par bloc consécutif avec la même limite
   SHAPE_MAX_STATEMENTS.
2. **Python `def f(): <expr>`** : une def one-line avec corps inline
   compte comme un corps (miroir de `hasInlineBody`).
3. **SQL** : `BEGIN`/`END` ouvrent/ferment un frame (procédure stockée),
   et les statements SQL (`SELECT/INSERT/UPDATE/DELETE/EXEC/MERGE`)
   comptent à l'intérieur.
4. **Template literals** : le contenu d'un template literal multi-lignes
   contenant du code (détection simple : contient `;` + `{`/`function`/
   `return`) n'est pas effacé par `stripStringsAndComments` pour le
   comptage — compte les statements à l'intérieur si le fichier est un
   fichier code.
5. **B4 (replace dans un corps existant)** : quand le texte ajouté n'ouvre
   AUCUN frame mais contient ≥ SHAPE_MAX_STATEMENTS+1 statements
   consécutifs, refuse-le aussi (le texte s'insère forcément dans un
   contexte existant — un squelette honnête n'aligne pas 4+ statements
   isolés). Mise à jour du reason : même hint + "Added statements
   without a frame".
6. **Commentaires contenant du code** (`// if(a){b();…}`) : reste
   NON compté (hors scope, dé-commentable via sed mais sed est déjà
   bloqué côté wiring au niveau ≥ 3) — documente-le en commentaire.

Mise à jour du header de dial.ts : « Neither an approval, nor a
`/learnbuild ship` window lifts the level protection. »

## Correctif gate.test.ts

- `composedDecide` doit refléter le wiring réel : handler gate
  (approve/ship/budget) PUIS handler dial (shape-check, PAS d'exception
  ship), et l'early-return bash/copy/move/undo d'index.ts est testé
  séparément (tu peux ajouter un test unitaire des REGEX du wiring :
  code-file detection sur `cat > f.ts <<EOF`, `cp x .vibe-wise/evil.ts`,
  un `node script.ts` NON mutant → pas de deny... — mais ces regex vivent
  dans index.ts (glue, non importable en node pur) : duplique-les dans
  le test avec un commentaire « miroir de index.ts — maintenir en
  sync » et teste-les).
- Ajoute des régressions B3 : one-liner dense DENY, def one-line DENY,
  SQL procédure DENY, template literal DENY, squelette TODO ALLOW,
  replace sans frame 20 statements DENY, replace sans frame 2 statements
  ALLOW.

## Vérification obligatoire

1. `node --test tests/` → 100% vert (75 tests + tes ajouts).
2. Rejoue les vecteurs de l'audit : `/tmp/lb-level-audit/run-all.sh` si
   présent (sinon réécris v2-shape-blindspots + v3-camouflage +
   v5-budget-ship dans /tmp/lb-level-fix/ contre les modules corrigés)
   et vérifie : B3 tous DENY, B4 replace-20 DENY, B5 ship ne lève plus
   rien (le suite composedDecide le prouve aussi).
3. dial.ts reste PUR (node:* only) et chargeable en node pur.

## Contraintes

- Ne modifie QUE `extensions/dial.ts` et `tests/gate.test.ts`.
- Pas de sous-agents, pas de hc. TypeScript erasable.

## Rapport

`hc send t22 "p2c: B3/B4 fixes + tests <n>/<n> verts + vecteurs rejoués <x> DENY + écarts"`.
