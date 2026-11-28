# p4a — Rapport : `capture.ts` + injection `shaky` du restore

Rapport long de la tâche `tasks/p4a-capture.md` (WORKHORSE, autonomie complète,
aucun sous-agent). Résumé envoyé : `hc send t22`.

## 1. Résultat

| Livrable | État |
|---|---|
| 1. `extensions/capture.ts` (pur, aucun import pi) | livré |
| 2. `shaky` (max 5) dans `buildRestoreMessage` | livré |
| 3. `tests/capture.test.ts` (`node --test`) | livré |

`node --test tests/` : **144/144 verts** (121 existants + **23 nouveaux**),
0 échec, 0 skip. `~/.learn-build/` réel intact (seul `config.json`, aucune
création) ; aucun dossier temporaire laissé derrière.

## 2. Fichiers touchés (périmètre respecté)

| Fichier | Lignes | Nature |
|---|---|---|
| `extensions/capture.ts` | 322 | nouveau, module pur |
| `extensions/restore.ts` | 182 | modifié (injection `shaky`, lecture bornée fail-open) |
| `tests/capture.test.ts` | 550 | nouveau, 23 tests |

Rien d'autre n'a été écrit par cette tâche (les notes `tasks/*.md` exceptées).
`extensions/index.ts` apparaît modifié dans `git status` : ce sont les ajouts
**du chantier p4b concurrent** (rappel des cartes dues, commande `builder`) —
pas de cette tâche, et aucun conflit avec les fichiers ci-dessus.

## 3. API livrée

`extensions/capture.ts` :

```ts
export interface TurnMutation { tool: string; path: string; ok: boolean }
export interface CaptureInput {
  mutations: TurnMutation[];
  presentedQuizIds: string[];
  validated: boolean;
  now?: number;            // additif : horloge injectable (tests)
}
export interface CaptureResult { recorded: number; quizSeen: string[]; lessonTouched: string | null }

export const MUTATION_ACTIVITY_KIND = "mutation";
export function collectMutations(toolResults: { toolName: string; isError?: boolean; text: string }[]): TurnMutation[];
export function flushCapture(deckDir: string, input: CaptureInput): CaptureResult;
export function captureNote(mutations: TurnMutation[], now?: number): string | null;
```

`extensions/restore.ts` (existant conservé, ajouts seulement) :

```ts
export const SHAKY_CONCEPTS_LIMIT = 5;
export function readShakyConcepts(dir?: string): string[];
export function shakyConceptsLine(shaky: readonly string[]): string;
export function buildRestoreMessage(stateDir: string, skillDir: string, shaky?: readonly string[]): string;
```

La signature de `buildRestoreMessage` reste compatible : `index.ts` et
`tests/state.test.ts` l'appellent avec deux arguments.

## 4. Décisions de conception

1. **Mécanique, jamais sémantique.** `collectMutations` ne lit que les
   résultats d'outils (`write`, `edit`, `replace`, `replace_match`, `insert`,
   `copy`, `move`), jamais le texte de l'assistant ; `ok: true` par
   construction, un `isError: true` est ignoré.
2. **Chemin extrait du résultat** : première ligne contenant un chemin ;
   motifs explicites (`Successfully wrote to <path>`,
   `Successfully replaced 2 block(s) in <path>.`, `... in notes.md`, ligne
   « path » nue, en-tête `+++ b/<path>`). Les lignes de code/diff
   (`+`, `-`, `@@`, `const …`, `=>`, …) sont ignorées pour qu'un corps de
   diff ne nomme jamais le fichier. Un résultat sans chemin reste une
   mutation (`path: ""`).
3. **Déduplication exacte** (même outil ET même chemin) : un résultat réémis
   ne compte qu'une fois ; un `write` puis un `edit` du même fichier sont
   deux mutations réelles.
4. **Une entrée `activity` par mutation**, `kind: "mutation"`, jour UTC
   (`toISOString().slice(0,10)`, comme `deck.ts`) et plafond 5000 (miroir de
   `logActivity`, privé dans `deck.ts`).
5. **Quiz présentés = `seen: true` posé sur le quiz du deck**, `attempts`
   jamais touché : « vu » ≠ « répondu » (un quiz reste ouvert tant que
   `attempts.length === 0`). `quizSeen` ne liste que les ids réellement
   trouvés dans le deck.
6. **Vu/validé** : `validated === true` (strictement) estampe
   `stepApprovedAt = now` sur la leçon `status: "live"` la plus récemment
   mise à jour. Une leçon terminée (même encore visible 2 h sur l'onglet
   Live) n'est pas « live » pour une approbation. `lesson.updatedAt` n'est
   pas modifié (pas de réordonnancement de l'onglet Live).
7. **Aucune écriture inutile** : tour silencieux (aucune mutation, aucun
   quiz, aucune validation) → le deck n'est pas réécrit du tout (même
   raisonnement que `takeUnreported` : un disque en lecture seule ne doit
   pas faire échouer un tour calme).
8. **Fail-open total** : `flushCapture` attrape tout ; si la sauvegarde
   échoue, il renvoie `{ recorded: 0, quizSeen: [], lessonTouched: null }`
   (honnête : rien n'est persisté). `collectMutations`/`captureNote`
   tolèrent les entrées runtime invalides (null, types inattendus).
9. **Sauvegarde atomique** via `saveDeck` de `deck.ts` (tmp + fsync +
   rename) : aucun `.tmp` ne survit, deck corrompu déjà quarantiné par
   `loadDeck` (`.bak`) avant réécriture.
10. **`captureNote`** : `null` si aucune mutation ; sinon
    `YYYY-MM-DD · build · <n> file(s): <jusqu'à 3 chemins distincts>`
    (date UTC, `n` = nombre de mutations, `file(s)` littéral, 3 chemins
    maximum). L'écriture dans `progress.md` reste une décision de la glue.
11. **Restore `shaky`** : source = `~/.learn-build/concepts.json` (fichier
    généré, autoritaire) ; **absent** → `deriveConcepts(loadDeck(dir))` ;
    une erreur (illisible, JSON invalide, forme inattendue) → ligne omise.
    Niveaux `shaky` seulement, max 5, pire `firstTry` d'abord, `firstTry`
    `null` en dernier, égalité triée par nom (ordre stable, indépendant de
    la locale). La ligne est ajoutée **après** les pointeurs existants,
    séparée par une ligne vide, et n'apparaît pas si la liste est vide.
    Les noms sont débarrassés de tout saut de ligne (une étiquette de
    concept ne peut pas ouvrir une nouvelle ligne dans le message injecté).
12. **Paramètre injectable** `shaky?` : la glue ou un test peut fournir la
    liste ; `[]` restitue le message de phase 1 à l'octet près.

## 5. Tests (23 nouveaux)

`tests/capture.test.ts` — tous en `fs.mkdtempSync`, `$HOME` redirigé vers un
dossier temporaire (aucune lecture/écriture du vrai `~/.learn-build`) :

- **collectMutations (5)** : filtre outils/erreurs ; chemins absolu/relatif/
  nu/en-tête de diff ; première ligne gagnante, corps de diff ignoré ;
  déduplication exacte mais write+edit conservés ; chemin introuvable →
  `path: ""` ; entrées bancales tolérées (null, nom d'outil espacé, `text`
  non-string), `e.g`/`i.e` non pris pour des fichiers.
- **flushCapture (11)** : activité par mutation + jour UTC ; quiz `seen` et
  `attempts` intacts ; `stepApprovedAt` sur la leçon live la plus récente
  (pas la `done`) ; pas de validation → pas de champ ; deck sans leçon live
  → activité quand même ; sauvegarde atomique sans `.tmp` ; tour calme →
  deck identique à l'octet ; deck corrompu → `.bak` + deck reconstruit sans
  crash ; sauvegarde impossible → résultat zéro, aucune exception ; entrée
  `null` → no-op ; plafond 5000 de l'activité respecté (2 nouveaux événements
  chassent les 2 plus anciens).
- **captureNote (2)** : `null` si vide ; format daté UTC ; 3 chemins
  distincts max, compteur = nombre de mutations ; cas sans chemin.
- **restore shaky (5)** : `concepts.json` prioritaire, `shaky` seulement,
  max 5, pire first-try d'abord, `null` en dernier ; dérivation depuis le
  deck quand le fichier est absent (vraie leçon + vraie réponse ratée via
  `deck.ts`) ; ni `shaky` ni erreur → ligne absente ; fichier corrompu → []
  sans exception ; liste injectable prioritaire sur le disque ; `$HOME` sans
  `~/.learn-build` → [], message phase 1 inchangé.

Commande : `node --test tests/` → `tests 144 / pass 144 / fail 0`.

## 6. Câblage restant (hors périmètre, pour l'orchestrateur)

`extensions/index.ts` ne devait **pas** être modifié par cette tâche ; les
livrables 1–2 sont donc des briques prêtes, pas encore branchées :

1. **`turn_end`** : `event.toolResults` → `collectMutations(...)` (mapper
   `toolName`, `isError`, texte des content parts), collecter les
   `presentedQuizIds` du tour et l'état `validated` (approbation en mémoire
   du gate) → `flushCapture(DECK_DIR, { mutations, presentedQuizIds, validated })`.
   `index.ts` flushe déjà `writeConcepts(DECK_DIR)` : ne pas l'ajouter à
   `flushCapture` (double écriture inutile de `concepts.json`).
2. **`progress.md`** : si `captureNote(mutations)` est non nul, l'ajouter au
   `progress.md` du state dir découvert (décision de la glue ; `capture.ts`
   reste pur et n'écrit jamais de note).
3. **Restore** : rien à faire — `buildRestoreMessage(dir, skill)` sans 3ᵉ
   argument lit le disque et injecte la ligne `shaky` (fail-open). Le 3ᵉ
   argument existe si la glue veut contrôler la liste (tests, debug).

## 7. Écarts / points à arbitrer

1. **E1 — capture non câblée.** Volontaire : `index.ts` est hors périmètre
   p4a (une autre tâche le modifie en parallèle). Sans câblage, `capture.ts`
   n'est appelé par personne (aucune régression, mais aucune capture réelle
   avant l'intégration §6).
2. **E2 — `Quiz.seen` / `Lesson.stepApprovedAt` non persistés par `deck.ts`.**
   Ces champs sont ajoutés au JSON de deck par `flushCapture` (conforme à la
   consigne), mais `normalizeQuiz`/`normalizeLesson` de `deck.ts` réparent
   champ par champ et **les abandonnent au prochain `loadDeck`**. Aucun
   consommateur aujourd'hui (dashboard/Live lisent `liveView`, qui ne les
   expose pas) et la notation est intacte (« ouvert » reste
   `attempts === 0`). Correctif propre hors périmètre p4a : déclarer
   `Quiz.seen?: boolean` et `Lesson.stepApprovedAt?: number` dans `deck.ts`
   + leurs normalizers (prolongement de D22). À planifier avant qu'un
   consommateur ne les lise.
3. **E3 — `restore.ts` lit le disque.** L'en-tête de phase 1 promettait
   « no filesystem read » ; doc/03 exige désormais les `shaky` dans le
   message. Choix : lecture bornée, fail-open, injectable par 3ᵉ paramètre
   (donc testable/déterministe). `doc/09` (« restore.ts — pointeurs
   uniquement ») et l'ancien commentaire nécessiteront une ligne de
   réconciliation doc à la release.
4. **E4 — tests du restore existants vs consigne.** La tâche demandait de
   mettre à jour les tests du restore s'il en existait, mais interdisait de
   toucher autre chose que les 3 fichiers listés. `tests/state.test.ts`
   (qui teste `buildRestoreMessage`) n'a donc **pas** été modifié ; les
   nouveaux comportements `shaky` sont couverts dans
   `tests/capture.test.ts`, et les 121 tests existants restent verts (le
   message par défaut n'ajoute rien quand aucun concept n'est `shaky`).
5. **E5 — format `captureNote`.** `file(s)` est écrit littéralement (gabarit
   `<n> file(s)`), `n` = nombre de mutations (une même ligne peut toucher
   deux fois le même fichier), 3 chemins **distincts** maximum, sans
   marqueur d'ellipse. À ajuster si l'orchestrateur préfère `files`/`file`.
6. **E6 — `copy`/`move`.** Le contrat « premier chemin de la ligne » fait
   nommer la **source** (`Copied src/a.ts to src/b.ts` → `src/a.ts`). Si la
   destination importe davantage, il faudra une règle dédiée.
7. **E7 — limites d'extraction.** Un chemin contenant une espace
   (`/tmp/my dir/a.ts`) peut être tronqué en `dir/a.ts` ; les chemins
   Windows (`C:\…`) ne sont pas reconnus (`a.ts` nu au mieux). Projet
   Linux/omarchy, aucune écriture ne dépend de ce chemin (il n'est que
   rapporté).
8. **E8 — pas de `concepts.json` dans `flushCapture`.** doc/09 le cite dans
   le flux `turn_end`, mais `writeConcepts` y est déjà câblé et le contrat
   détaillé de `flushCapture` ne le mentionne pas : une seule source
   d'écriture (evite un double flush et un couplage inutile).

## 8. Vérifications

- `node --test tests/` → 144/144 (23 nouveaux), ~500 ms.
- Import des modules : `capture.ts` n'exporte aucun symbole pi ; aucun
  import de `@earendil-works/*` ni de `typebox`.
- `~/.learn-build/` réel : `config.json` uniquement avant et après ; aucun
  `deck.json`/`concepts.json` créé par les tests.
- Aucun fichier `.tmp`, aucun dossier `lb-capture-*` résiduel dans `/tmp`.
- Seuls `extensions/capture.ts`, `extensions/restore.ts`,
  `tests/capture.test.ts` (+ ce rapport) ont été écrits par p4a.
