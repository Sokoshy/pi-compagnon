# Phase 2-a — `dial.ts` (niveaux 0-5 + shape-check) + `reset.ts` + `tests/gate.test.ts` + `tests/reset.test.ts`

Tu es le WORKHORSE de **pi-learn-build**. Cette tâche produit les modules
**PURS** `dial.ts` et `reset.ts` + deux fichiers de tests `node --test`.
L'intégration dans index.ts (commandes, wiring gate) est faite par
l'orchestrateur — tu exposes des interfaces propres.

## Contrat à lire AVANT d'écrire

1. `doc/05-DIAL-ET-GATE.md` EN ENTIER (le dial est TA spec — table des
   niveaux, règles, shape-check niveaux ≥ 3, niveau 0 ⇔ mode off).
2. `doc/03-ETAT-APPRENANT.md` §Reset (les 6 étapes) + §Pause/resume.
3. `doc/04-COMMANDES.md` (level, ship, pause, resume, reset — textes).
4. `doc/10-PHASES-ET-CRITERES.md` §Phase 2 (critères).
5. `doc/09-ARCHITECTURE.md` (modules purs vs glue).
6. Sources d'inspiration (clones déjà présents) :
   - `/tmp/sk/data/levels.json` (structure des niveaux + commentaires
     shape_check — notre polarité est INVERSÉE : l'IA écrit par défaut)
   - `/tmp/sk/scripts/shape-check.ts` (classification de lignes, fail-closed)
   - `/tmp/vw/skills/reset/reset.py` (logique reset : snapshot, fingerprint,
     confirmation, backup, atomicité) + `/tmp/vw/tests/test_reset.py`
     (les 15 cas à porter)
7. `extensions/gate.ts` (déjà livré : decide(), WRITE_TOOLS, MUTATION_BUDGET,
   GateState) et `extensions/state.ts` (discoverStateDir) — tu les UTILISES
   dans les tests (imports relatifs ./gate.ts, ./state.ts) mais tu NE LES
   MODIFIES PAS.
8. `tasks/decisions.md` D19 si ajouté (niveaux embarqués).

## Livrables

### 1. `extensions/dial.ts` (PUR — données + shape-check)

```ts
export interface LevelSpec {
  n: 0 | 1 | 2 | 3 | 4 | 5;
  name: string;              // "off" | "ai-writes-validated" | ...
  aiWrites: string;          // description FR/EN courte
  humanWrites: string;
  checkpoints: string;        // quels checkpoints à ce niveau
}
export const LEVELS: Record<number, LevelSpec>;   // 0-5, données doc/05 :
// 0 : mode off — apprentissage désactivé, pas de checkpoints
// 1 (défaut) : l'IA écrit tout ; l'humain conçoit/valide chaque étape ;
//     checkpoints Build/Design/Implementation complets
// 2 : l'IA écrit tout AVEC quelques trous marqués `À COMPLÉTER (à toi)` ;
//     l'humain remplit les petits trous désignés ; checkpoints complets
// 3 : l'IA écrit squelettes, signatures, config ; PAS les corps ;
//     l'humain écrit les corps de fonctions ;
//     checkpoints Design + review du squelette
// 4 : l'IA fournit hints et exemples courts (≤ 8 lignes) + review ;
//     l'humain écrit presque tout ; checkpoints Design + review pas à pas
// 5 : l'IA ne code rien (questions, review, hints) ; l'humain écrit tout ;
//     checkpoints Design + drills
export function isValidLevel(n: number): boolean;
export function levelSpec(n: number): LevelSpec;  // clamp 0-5

// --- shape-check (niveaux ≥ 3, doc/05 : « shape-check simple : gros blocs
// d'ajouts dans un corps de fonction → deny avec raison + hint ladder
// L0–L4 à la demande ») ---
export interface ShapeCheckResult { ok: boolean; reason?: string;
  suspiciousBlocks: number }
export function shapeCheckAddedText(addedText: string,
  fileExtension: string): ShapeCheckResult;
// Heuristique SIMPLE et conservatrice-faite-fermée (inspirée sk shape-check,
// polarité inversée : ce qui est réservé à l'humain = les CORPS) :
// - classer chaque ligne ajoutée : signature/marqueur vs statement.
//   Marqueurs autorisés dans un corps : `À COMPLÉTER`, `TODO`, `FIXME`,
//   `pass`, `...`, `throw new Error("not implemented")`, commentaires,
//   signatures (`function f(...)`, `def f(`, `{`, `}`, `)`, `;` isolé,
//   lignes vides).
// - un « gros bloc » = plus de SHAPE_MAX_STATEMENTS (constante, défaut 3)
//   lignes de statement consécutives à l'intérieur d'un corps
//   (entre une signature/`{` et sa fermeture).
// - markup/config (.json, .yaml, .toml, .md, .txt, .html, .css, .env,
//   .csv, .xml, .ini, .svg) : jugé par le nombre de lignes ajoutées
//   uniquement (> SHAPE_MAX_FILE_LINES, défaut 40) — pas de notion de
//   « corps » ; doc/05 : niveau 3 permet « config ».
// - ok=false uniquement sur détection explicite ; toute erreur → ok=true
//   (fail-open, le gate ne doit jamais bloquer la session par accident).
// Le reason (anglais, ≤ 2 phrases) cite le niveau et l'échelle d'aide :
// "Level 3+: function bodies are yours to write — I provide skeletons,
// signatures and hints (ask for the hint ladder L0–L4)."
export const SHAPE_MAX_STATEMENTS = 3;
export const SHAPE_MAX_FILE_LINES = 40;

// --- cohérence niveau 0 ⇔ mode off (doc/05) ---
export function levelZeroIsModeOff(level: number, mode: string): boolean;
// true si (level === 0 && mode === "off") || (level > 0 && mode !== "off")
```

### 2. `extensions/reset.ts` (PUR — port de reset.py, sans Python)

```ts
export interface ResetPreview {
  status: "preview" | "no_notes";
  project?: string; state?: string; files: string[];
  backupParent?: string; fingerprint?: string;
}
export interface ResetResult {
  status: "done" | "failed" | "no_notes" | "stale";
  backupDir?: string; error?: string;
}
export function freshTemplates(): Record<string, string>;
// Les 3 templates frais (port de FRESH de reset.py, adaptés à nos
// state-templates.md : profile.md avec `Onboarding: incomplete` +
// `Onboarding reset: pending` + Remaining line, progress.md, project-map.md).
export function snapshot(cwd: string): { state: string | null;
  notes: Record<string, Buffer>; fingerprint: string | null };
// Port EXACT : discoverStateDir (importe ./state.ts) ; lire les 3 fichiers ;
// non-régulier (symlink, dossier) → throw ValueError équivalent (Error) ;
// fingerprint = SHA-256(state path + nom+contenu hex de chaque note).
export function reset(cwd: string, confirmation?: string): ResetPreview | ResetResult;
// Port EXACT de reset.py : confirmation absente → preview (status
// "preview", ne touche rien) ; pas de notes → no_notes ; confirmation !=
// fingerprint → status "stale" (RIEN n'est réinitialisé) ; sinon :
// 1. backup COMPLET des notes actuelles dans <state>/backups/reset-<ISO>/
//    (fsync, mkdir -p ; backup dir symlink → refus AVANT toute écriture) ;
// 2. échec du backup → status "failed" + notes INTACTES + error ;
// 3. remplacement atomique : écrire .tmp puis rename, par fichier ;
// 4. échec partiel → status "failed" + backupDir préservé + error.
// JAMAIS : toucher au deck global ~/.learn-build/**, toucher d'autres
// fichiers que les 3 notes, suivre un symlink.
export function backupsDir(state: string): string;
```

### 3. `tests/gate.test.ts` (node --test — « niveaux × outils × patterns bash »)

Couvre la matrice doc/10 §Phase 2 via `decide()` (gate) × `LEVELS` (dial) :
- Pour chaque niveau 0-5 × tools {write, edit, replace, insert, copy, move,
  undo_last_change, bash} : le comportement attendu (gate on, budget 0 /
  approbé / ship) ;
- `level 3` + approbation active + write d'un fichier .ts avec un gros corps
  (> 3 statements consécutifs dans un corps) → **DENY avec le reason
  shape-check** (l'approbation ne contourne PAS le niveau) ; squelette avec
  `À COMPLÉTER` → ALLOW ;
- `level 3` + config .json de 30 lignes → ALLOW ; 60 lignes → DENY ;
- `level 1/2` + gros corps + approbation → ALLOW (le shape-check ne s'applique
  qu'aux niveaux ≥ 3) ;
- patterns bash : un échantillon representatif du gate (read-only → ALLOW ;
  `rm` → DENY sans approbation, ALLOW avec approbation+budget, re-DENY à
  l'épuisement du budget ; `ship` actif → ALLOW sans consommer le budget ;
  ship expiré → re-DENY) — une vingtaine d'assertions suffit (l'audit p1d
  couvre le reste) ;
- deny reasons citent toujours les échappatoires ; shape-check reason cite
  le hint ladder.
NB : decide() du gate actuel ne connaît pas le niveau — teste la
COMBINAISON : gate.decide() pour la polarité approbation, puis
dial.shapeCheckAddedText() sur le contenu quand level ≥ 3 et decide a
retourné allow ; le DENY final = deny du gate OU shape-check échoué.
(Le wiring exact est dans index.ts — les tests valident les deux briques
et leur composition.)

### 4. `tests/reset.test.ts` (port des 15 cas de test_reset.py)

Porte tous les cas : preview+cancel ne touche rien, reset sauvegarde et
relance l'onboarding, dossier imbriqué + legacy, .vibe-wise prioritaire
sans toucher le legacy, worktree, sans git ne reset pas le parent, pas
d'état/état vide ne crée rien, état partiel + resets répétés préservent
chaque backup, confirmation périmée rejetée avant écriture, confirmation ne
peut pas viser un autre projet, état symlink non suivi, notes non-régulières
rejetées, backup dir symlink rejeté avant modification, échec du backup ne
modifie pas les notes, échec du remplacement conserve le backup complet et
rapporte l'échec.

## Contraintes

- Modules purs : `node:*` + imports relatifs `./state.ts` (aucun import pi) ;
  TypeScript erasable ; jamais de throw vers l'appelant sur les chemins
  données (reset() DOIT throw sur non-régulier selon le port EXACT — wrap
  dans le handler index.ts, documente-le dans le commentaire).
- Ne modifie RIEN en dehors de `extensions/dial.ts`, `extensions/reset.ts`,
  `tests/gate.test.ts`, `tests/reset.test.ts`. Ne touche PAS à gate.ts,
  state.ts, config.ts, index.ts, ni doc/, skills/, tasks/.
- Pas de sous-agents, pas de hc, pas d'install npm.

## Auto-vérification

`node --test tests/` → TOUT vert (state 30 + gate + reset), 0 skip. Relis
doc/05 face à chaque niveau, doc/03 face à chaque étape du reset. Vérifie
que `node -e "import('./extensions/dial.ts')"` et `./reset.ts` chargent
sans pi.

## Rapport

`hc send t22 "p2a: <livrables> + <résultat node --test> + <écarts>"`
(rapport long → `tasks/p2a-report.md` puis envoie le chemin).
