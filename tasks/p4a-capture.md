# Phase 4-a — `capture.ts` (flush turn_end) + injection `shaky` dans le restore + tests

Tu es le WORKHORSE de **pi-learn-build**. Trois livrables : le module de
capture proactive (mécanique, jamais sémantique), l'injection des concepts
`shaky` dans le message de restauration, et les tests.

## Contrat à lire AVANT d'écrire

1. `doc/09-ARCHITECTURE.md` ligne `capture.ts` : « turn_end → progress.md +
   deck + concepts.json (capture proactive) » + §Modules purs vs glue.
2. `doc/10-PHASES-ET-CRITERES.md` §Phase 4 : « capture.ts (flush par tour :
   mutations, quiz ouverts, vu/validé), concepts.json + injection des shaky
   dans le restore ».
3. `doc/03-ETAT-APPRENANT.md` §Restore : le message liste les concepts
   `shaky` (max 5) pour pitcher les explications.
4. `doc/06-DASHBOARD-ET-SM2.md` §concepts.json (seuils exposed/shaky/solid,
   générés jamais édités à la main) — `extensions/deck.ts` exporte déjà
   `deriveConcepts`/`writeConcepts`.
5. `extensions/deck.ts` (types réels : DeckData, Lesson, Quiz, Card,
   addItems, liveLessons, deckFilePath), `extensions/restore.ts`
   (buildRestoreMessage), `extensions/index.ts` (uniquement pour COMPRENDRE
   le câblage — tu ne le modifies PAS).

## Livrable 1 : `extensions/capture.ts` (PUR — aucun import pi)

```ts
export interface TurnMutation { tool: string; path: string; ok: boolean; }
export interface CaptureInput {
  mutations: TurnMutation[];      // tool results du tour (write/edit/…)
  presentedQuizIds: string[];     // ids de quiz montrés en chat ce tour
  validated: boolean;             // un checkpoint d'implémentation a été approuvé ce tour
}
export function collectMutations(toolResults: { toolName: string; isError?: boolean; text: string }[]): TurnMutation[];
// Pur : garde write/edit/replace/replace_match/insert/copy/move réussis ;
// extrait le chemin du texte du résultat (première ligne contenant un
// chemin, ou "Successfully wrote to <path>" etc.) ; doublons dédupliqués.

export interface CaptureResult { recorded: number; quizSeen: string[]; lessonTouched: string | null; }
export function flushCapture(deckDir: string, input: CaptureInput): CaptureResult;
// - deck.json : logActivity(deck, "mutation", now) par mutation (lwc :
//   l'activité nourrit l'onglet Progress 14 jours) ; les quiz présentés
//   marqués `seen: true` (les quiz gardent "ouverts" = attempts === 0) ;
//   si `validated` et une leçon live existe → lesson.stepApprovedAt = now.
// - atomic save (pattern deck.ts : tmp + rename).
// - zéro leçon live → mutations quand même loguées dans activity, mais
//   rien d'autre ; JAMAIS d'erreur non catchée (fail-open).

export function captureNote(mutations: TurnMutation[]): string | null;
// Ligne mécanique optionnelle pour progress.md (le modèle reste propriétaire
// du fichier) : null si vide ; sinon une entrée datée `YYYY-MM-DD · build ·
// <n> file(s): <paths tronqués à 3>` — la décision d'écrire revient à la
// glue (index.ts), pas au module.
```

## Livrable 2 : `shaky` dans le restore (`extensions/restore.ts`)

`buildRestoreMessage` ajoute, après les pointeurs existants, une ligne :
`Shaky concepts to re-anchor (max 5): <c1>, <c2>…` — lue depuis
`~/.learn-build/concepts.json` (via `deriveConcepts` du deck si le fichier
est absent) : niveaux `shaky` uniquement, max 5, ordre pire first-try
d'abord ; aucun concept → ligne omise. Toute erreur → ligne omise
(fail-open, le restore ne casse jamais). Mets à jour les tests du restore
s'il en existe ; sinon n'en crée pas spécifiquement.

## Livrable 3 : `tests/capture.test.ts` (`node --test`)

collectMutations (filtre outils, doublons, échec ignoré, chemin extrait),
flushCapture (activity loguée, quiz seen, stepApprovedAt, deck sans leçon,
sauvegarde atomique, deck corrompu → pas de crash), captureNote (null si
vide, format daté). mkdtemp UNIQUEMENT (jamais le vrai ~/.learn-build).

## Contraintes

- TypeScript erasable, aucun import pi dans capture.ts.
- Ne modifie RIEN en dehors de `extensions/capture.ts`,
  `extensions/restore.ts`, `tests/capture.test.ts`. Pas de sous-agents,
  pas de hc. `node --test tests/` doit rester 100 % vert (121+tests).

## Rapport

`hc send t22 "p4a: capture.ts + shaky restore livrés, <n> tests verts + écarts"`
(rapport long → `tasks/p4a-report.md`).
