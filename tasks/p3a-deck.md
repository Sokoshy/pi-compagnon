# Phase 3-a — `deck.ts` (port store.js SM-2 + concepts.json) + `tests/deck.test.ts`

Tu es le WORKHORSE de **pi-learn-build**. Cette tâche porte le moteur
d'apprentissage de learn-with-claude (`/tmp/lwc/mcp/store.js`, MIT) en
module **PUR** TypeScript : le deck SM-2 **global cross-projets**
`~/.learn-build/deck.json` + la dérivation `concepts.json`.

## Contrat à lire AVANT d'écrire

1. `doc/06-DASHBOARD-ET-SM2.md` EN ENTIER — TA spec (deck, carte, grading,
  maturité, lapse 10 min, takeUnreported, concepts dérivation).
2. `doc/03-ETAT-APPRENANT.md` §Deux emplacements (~/.learn-build = global).
3. `doc/09-ARCHITECTURE.md` (deck.ts PUR, testé ; tools lb_lesson/lb_items/
   lb_answer — les tools eux-mêmes sont câblés par l'orchestrateur, tu ne
   fais que le module).
4. Sources à porter fidèlement :
   - `/tmp/lwc/mcp/store.js` (429 l.) — TOUTES les fonctions listées
     ci-dessous (sauf agents/mode : exclus).
   - `/tmp/lwc/test/learn.test.js` (291 l.) — les tests à porter.
5. `extensions/config.ts` — importe `learnBuildDir()` de là (pur, node:*
   seulement). `tasks/decisions.md` D13.

## Périmètre (adaptations lwc → pi-learn-build)

- HOME = `learnBuildDir()` (~/.learn-build) — PAS de variable
  d'environnement LEARN_HOME (notre config vit dans config.json via
  config.ts ; pour les TESTS, le chemin du dossier DOIT être injectable :
  paramètre `dir` en tête de chaque fonction ou un `createDeck(dir)`
  factory — choisis le plus propre et documente).
- EXCLUS du port : agents (setAgent/getAgents/agentStamp — le header
  dashboard lwc n'existe pas chez nous), mode (getMode/setMode — c'est
  config.ts qui gère `mode`), CLI.
- Notre carte a en PLUS : `firstTry` (bool | null : première réponse au
  quiz lié correcte — pour les miss-cards ; null pour les cartes
  normales) — doc/06 : `{ id, front, back, tags[], ease, interval, due,
  lapses, firstTry }`.

## Interface à livrer (extensions/deck.ts, PUR, imports node:* + ./config.ts)

```ts
export interface DeckData { version: number; lessons: Lesson[];
  cards: Card[]; quizzes: Quiz[]; activity: { at: number; day: string; kind: string }[] }
export interface Lesson { id; title; goal; critique; tags; project;
  status: "live" | "done"; createdAt; completedAt; updatedAt; summary;
  changes: { file?: string; what: string; why: string }[];
  concepts: string[]; notes: { id; title; body; createdAt }[] }
export interface Card { id; lessonId; front; back; tags; ease; interval;
  reviews; lapses; createdAt; due; lastReviewed; fromQuiz?; firstTry: boolean | null }
export interface Quiz { id; lessonId; kind: "predict" | "check" | "diff";
  question; options; answerIndex; explanation; tags; createdAt;
  attempts: { at; chosen; correct; source; reported }[] }

export function deckFilePath(dir?: string): string;
export function loadDeck(dir?: string): DeckData;             // tolérant : absent → empty, corrompu → empty + .bak du fichier corrompu
export function saveDeck(db: DeckData, dir?: string): void;   // tmp+rename atomique
// lessons
export function createLesson(dir: string, input: { title; goal?; critique?; project?; tags? }, cwd: string): Lesson;  // project = basename(cwd)
export function addItems(dir: string, input: { lesson_id; flashcards?; quiz?; notes?; changes?; summary? }): { cards: Card[]; quizzes: Quiz[] };
export function completeLesson(dir: string, input: { lesson_id; summary?; changes?; concepts? }): { lesson: Lesson; score: { answered; correctFirstTry; total }; missed: { question; chose; correct }[]; cards: number };
// quizzes — grading TOUJOURS ici (serveur ET lb_answer appellent ça)
export function answerQuiz(dir: string, input: { quiz_id; chosen_index; source }): {
  correct; chosen; correct_index; correct_answer; explanation;
  created_flashcard: string | null;  // une question ratée → carte due dans 10 MIN (doc/06), une seule fois par quiz (fromQuiz)
  lesson_score };
export function takeUnreported(dir: string): { question; correct; chose; answer }[];
  // marque reported=true — JAMAIS deux fois le même item (doc/06)
// SM-2
export function schedule(card: Card, grade: "again" | "hard" | "good" | "easy", now?: number): Card;
  // port EXACT de schedule() lwc : again → interval 0, ease -0.2 (min 1.3), due +10min ;
  // good/easy → interval croissant, ease ±0.15 ; hard → ×1.2
export function dueCards(dir: string, opts?: { limit?; tag?; include_upcoming? }): (Card & { lesson: string })[];
export function gradeCard(dir: string, input: { card_id; grade }): { card_id; next_due; interval_days };
// vues
export function liveLessons(dir: string, now?: number): unknown[];  // port lwc : dernière leçon par projet, live ou finie < 2h
export function progress(dir: string, now?: number): { mode?; lessons; cards; cards_due; cards_mature; quizzes_answered; first_try_accuracy; streak_days; weakest_topics; insights; recent_lessons };
  // port lwc progress() + insights() (14 jours, topics weakest-first, mémoire new/learning/young/mature)
// concepts.json (doc/06 §concepts — GÉNÉRÉ, jamais édité à la main)
export function deriveConcepts(db: DeckData, now?: number): Record<string, { level: "exposed" | "shaky" | "solid"; since: number; firstTry: number | null; cards: number; lapses: number }>;
  // - exposé sur les TAGS des cartes+quiz (hors "missed")
  // - exposed : ≥1 carte/quiz vu, jamais raté en first-try, < 2 reviews
  // - shaky   : ≥1 lapse OU first-try < 0.6
  // - solid   : aucune carte du tag en zone learning (interval < 3) ET interval max ≥ 21 ET first-try ≥ 0.8
  // - since = jours depuis la première activité du tag ; firstTry = taux first-try (null si aucune réponse)
export function writeConcepts(dir: string, now?: number): void;  // flush concepts.json (atomique)
```

## tests/deck.test.ts (`node --test`, port de learn.test.js + concepts)

Porte les tests lwc : lesson → quiz → miss devient flashcard (due 10 min,
pas deux fois) ; intervals SM-2 croissants + `again` reset ; due cards &
progress ; takeUnreported jamais deux fois ; liveLessons ; streak.
AJOUTE : dérivation concepts (exposed/shaky/solid avec les seuils EXACTS
doc/06 + since + firstTry null) ; deck corrompu → empty + .bak ;
atomicité (pas de .tmp restant) ; cross-projets (deux leçons de projets
différents dans le même deck global). Le dossier deck des tests :
`fs.mkdtempSync(os.tmpdir()...)` (JAMAIS le vrai ~/.learn-build).

## Contraintes

- PUR : `node:*` + `./config.ts` uniquement ; TypeScript erasable ;
  jamais de throw non documenté (les erreurs de validation d'INPUT
  (carte sans front, quiz sans options…) lèvent — comme lwc — c'est
  l'appelant glue qui attrape).
- Ne modifie RIEN en dehors de `extensions/deck.ts` et
  `tests/deck.test.ts`. Pas de sous-agents, pas de hc.

## Auto-vérification

`node --test tests/` tout vert (83 existants + tes ajouts) ; `node -e
"import('./extensions/deck.ts')"` charge sans pi ; relis doc/06 face à
chaque fonction.

## Rapport

`hc send t22 "p3a: deck.ts + <n> tests verts + écarts"` (rapport long →
`tasks/p3a-report.md` + chemin).
