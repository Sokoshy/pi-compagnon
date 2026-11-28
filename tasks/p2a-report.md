# Phase 2-a — rapport (`dial.ts`, `reset.ts`, `tests/gate.test.ts`, `tests/reset.test.ts`)

**Statut : livré, tout vert.** Aucun sous-agent, aucune installation, aucun fichier hors
des 4 livrables (les tests n'ont pas été touchés ailleurs ; `extensions/index.ts` était
déjà modifié par l'orchestrateur avant mon premier write, mtime 13:09 vs 13:12).

```
node --test tests/   →  tests 75 · pass 75 · fail 0 · skipped 0
                        (state 30 + gate 25 + reset 20)
node -e "import('./extensions/dial.ts')" → 8 exports, sans pi
node -e "import('./extensions/reset.ts')" → 4 exports, sans pi
```

## 1. `extensions/dial.ts` (pur, 0 import)

Exporte exactement le contrat : `LevelSpec`, `LEVELS` (0-5), `isValidLevel`, `levelSpec`
(clamp 0-5, non fini → défaut 1), `ShapeCheckResult`, `shapeCheckAddedText`,
`SHAPE_MAX_STATEMENTS = 3`, `SHAPE_MAX_FILE_LINES = 40`, `levelZeroIsModeOff`.
Plus `DEFAULT_LEVEL = 1` (utile au wiring).

- **Table des niveaux** : doc/05 verbatim (noms `off`, `ai-writes-validated`,
  `ai-writes-with-gaps`, `skeletons`, `hints-and-examples`, `human-writes-all` ;
  colonnes `aiWrites` / `humanWrites` / `checkpoints` en français, comme le doc).
- **Shape-check (≥ 3)** :
  - markup/config (12 extensions du contrat : json, yaml, toml, md, txt, html, css,
    env, csv, xml, ini, svg) → **lignes ajoutées non vides > 40 → deny** ;
  - code (tout le reste) → **budget de 3 statements par corps** (accolades ou blocs
    indentés `def:`/`if:`…). Marqueurs autorisés : `À COMPLÉTER`/`A COMPLETER`, `TODO`,
    `FIXME`, `pass`, `...`, `not implemented`/`unimplemented`/`NotImplemented*` —
    plus commentaires, lignes vides, accolades/punctuation et signatures (y compris
    `id: string;` de champ d'interface, sinon tout squelette TS était refusé) ;
  - **deny uniquement sur détection explicite**, toute erreur interne → `ok: true`
    (fail-open) ; `reason` en anglais, 2 phrases max, cite le niveau et le hint ladder
    L0–L4 ; `suspiciousBlocks` = nombre de corps fautifs (1 pour un fichier markup).
- **Écart assumé vs le texte du contrat (documenté dans le module)** : le compteur est
  **par corps** et non « statements consécutifs » — sinon un `}` ou un commentaire
  blanchissait un corps rempli (mon premier jet laissait passer
  `for {…}; s=…; log(); return`). Un bloc imbriqué ne remet pas le compteur du corps
  englobant à zéro. Le reste de l'heuristique reste simple (pas d'analyseur).
- **Limite connue (documentée)** : `function f() { return 1; }` en une ligne au niveau
  module n'est pas compté (pas de corps ouvert) ; c'est le prix de la simplicité et le
  gate garde son budget de mutations. Non testé comme trou.

## 2. `extensions/reset.ts` (pur, `node:*` + `./state.ts`)

Exporte `ResetPreview`, `ResetResult`, `freshTemplates`, `snapshot`, `reset`,
`backupsDir`. Port fidèle de `reset.py` :

1. `snapshot()` = `discoverStateDir` + lecture des 3 notes ; note **non régulière →
   throw** (symlink/dossier/illisible), absente → simplement omise ; empreinte
   SHA-256(state + nom+hex de chaque note, présence incluse).
2. `reset(cwd)` sans confirmation → `{status:"preview", project, state, files,
   backupParent, fingerprint}`, **rien écrit**.
3. pas de notes → `{status:"no_notes", files:[]}` ; confirmation ≠ empreinte (notes
   changées ou autre projet) → `{status:"stale", error}`, **rien réinitialisé**.
4. confirmation OK → refus **avant toute écriture** si `<state>/backups` est un symlink
   ou n'est pas un dossier (`status:"failed"`, message « Backup path… ») ; backup
   complet (`reset-<ISO>-<rand>`, mode 0700, `writeFileSync` + `fsync`, puis fsync du
   dossier) ; templates frais écrits en `.new-*` **dans le backup** ; re-snapshot
   (notes changées pendant le backup → échec, notes actives intactes) ; remplacement
   **atomique par rename, fichier par fichier** ; échec partiel → `{status:"failed",
   backupDir, error:"Reset did not complete. Backup location: …"}`, backup complet gardé.
5. `status:"done"` + `backupDir`. Jamais `~/.learn-build/**`, jamais d'autre fichier que
   les 3 notes, jamais de suivi de symlink.
- **Politique d'erreur documentée en tête de module** : les chemins « données » rendent
  des statuts ; `reset()` **throw** sur cwd invalide et note non régulière (port exact),
  le handler `index.ts` enveloppe déjà.
- Templates adaptés à `skills/learn-build/state-templates.md` : `Learning mode: active`,
  `Onboarding: incomplete`, `Onboarding reset: pending`, ligne
  `Remaining onboarding: …` (les 5 questions de doc/03), `progress.md` /
  `project-map.md` frais. Un objet neuf à chaque appel.

## 3. `tests/gate.test.ts` (25 tests)

`decide()` (gate) × `LEVELS`/`shapeCheckAddedText` (dial) via un helper de composition
qui énonce la règle que `index.ts` doit appliquer :

```
niveau 0 (⇔ mode off) → apprentissage coupé, aucun checkpoint : rien n'est gaté
niveaux 1-2           → le gate seul (polarité approbation)
niveaux ≥ 3           → le gate, PUIS le shape-check sur le texte ajouté
                        (ni l'approbation ni `ship` ne contournent le niveau)
```

Couverture : table des niveaux et clamp ; cohérence niveau 0 ⇔ mode off ; seuils ;
shape-check unitaire (squelettes TS/Python, 3 statements = ok, 4 = deny, corps Python
indenté, fichier plat non jugé, 30/40/41/60 lignes markup, extensions `json`/chemin,
entrées non-string) ; **matrice 6 niveaux × 8 tools** (write, edit, replace, insert,
copy, move, undo_last_change, bash) × 4 états (sans approbation → deny, approbation →
allow + budget 10→9, ship → allow sans budget, approbation/ship + gros corps → deny
shape aux niveaux 3-5 et allow aux niveaux 1-2) ; budget 10 mutations puis re-deny ;
`level 3` + approbation + `.ts` gros corps → **DENY shape** ; squelette `À COMPLÉTER` →
ALLOW ; `.json` 30 lignes ALLOW / 60 DENY ; bash (read-only ALLOW sans budget, `rm`
DENY puis ALLOW ×10 puis re-DENY, writes déguisées, cible `.vibe-wise/**` exemptée,
ship puis re-armement après expiration, level 0) ; toute raison de deny cite
`checkpoint` + `/learnbuild ship` + `/learnbuild gate off` ; toute raison shape cite
`Level 3+` + `hint ladder`.

## 4. `tests/reset.test.ts` (20 tests)

Les 15 cas de `test_reset.py` portés (preview/cancel sans effet, backup + onboarding
relancé, dossier imbriqué + legacy, `.vibe-wise` prioritaire, plus proche état +
frontières repo/worktree, sans git pas de parent, pas d'état/état vide ne créent rien,
état partiel + resets répétés gardent chaque backup, confirmation périmée rejetée avant
écriture, confirmation d'un autre projet rejetée, état symlink non suivi, notes non
régulières rejetées, `backups/` symlink refusé avant modification, échec du backup →
notes intactes, échec du remplacement → backup complet + échec rapporté) + 5 tests
supplémentaires : templates frais, `snapshot` (vide / stable / non régulier),
`backupsDir` + cwd invalide, « aucun jeton (`undefined`/`null`) ne reset jamais », et
un garde-fou statique (le module n'importe pas `node:os` / n'écrit qu'à partir du
dossier d'état). Les échecs injectés patchent `fs.writeFileSync` / `fs.renameSync`
(équivalent `patch.object` du test Python), restaurés en `finally`.

## 5. Écarts / points à arbitrer par l'orchestrateur (`index.ts`, hors de mon périmètre)

1. **`ship` vs niveau ≥ 3** : `index.ts` sort du shape-check quand `isShipped()`. Mon
   test encode l'inverse (doc/05 : `ship` est une échappatoire du **gate**, pas du
   dial). À trancher — si `index.ts` garde son comportement, il faudra assouplir ce
   test (ou documenter que `ship` lève aussi les corps).
2. **Niveau 0 et gate armé** : `index.ts` met `mode = "off"` à `level 0` mais ne
   contourne pas le gate. Avec un gate armé et 0 budget, les writes restent bloqués à
   `level 0` alors qu'il n'y a plus de checkpoint à valider (footgun). Ma composition
   contourne le gate à `level 0`.
3. **Périmètre des tools** : `index.ts` applique le shape-check à
   `write/edit/replace/replace_match/insert` seulement ; `copy`/`move` (qui dupliquent
   du code) et `undo_last_change` n'y passent pas.
4. **Shape-check seulement gate ON** : conforme à doc/05 (« le gate (si on) bloque
   aussi »), donc un niveau 3 gate OFF n'est pas contraint — c'est voulu, testé ainsi.
5. **Niveaux 4/5** : doc/05 ne mécanise que « les corps » ; « l'IA n'écrit rien » au
   niveau 5 reste **comportemental** (skill/hints). Aucun deny global de niveau 5 n'est
   ajouté — à confirmer côté orchestration.
6. `ResetResult` ne porte pas `project`/`state` (contrat respecté) : `index.ts` les
   obtient déjà via `snapshot()` dans son preview.
7. `reset()` laisse les `.new-*` d'un remplacement avorté **dans le dossier de backup**
   (comme `reset.py`) ; l'état actif, lui, n'est jamais touché.

## 6. Vérifications doc

- doc/05 : chaque ligne de la table des niveaux re-vérifiée (IA écrit / humain écrit /
  checkpoints) ; règle « niveau ≥ 3 : gate bloque les parties réservées, reason + hint
  ladder L0–L4 » ; « niveau 0 ⇔ mode off ».
- doc/03 §Reset : les 6 étapes couvertes, plus la non-régularité et les symlinks ;
  §Pause/resume : le profil reseté est `active`, la ligne de mode n'est pas cassée.
- doc/04 : textes de `level` / `ship` / `reset` respectés (le reset est par projet, deck
  global intact).
- doc/09 : modules purs (`node:*` + `./state.ts`), aucun import pi, TS erasable
  (chargés tels quels par node 26).
