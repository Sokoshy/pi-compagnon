# Phase 3-a — rapport (`extensions/deck.ts` + `tests/deck.test.ts`)

**Statut : livré, tout vert.** Aucun sous-agent lancé, aucun `hc` pendant le
travail (seulement le message de rapport final). Deux fichiers touchés, exactement
le périmètre :

| Fichier | Lignes | Rôle |
|---|---|---|
| `extensions/deck.ts` | 1238 (dont ~200 de doc) | module **pur** : deck global `~/.learn-build/deck.json` (port `mcp/store.js`) + `concepts.json` dérivé |
| `tests/deck.test.ts` | 729 | port `test/learn.test.js` + 18 tests (concepts, corruption, atomicité, cross-projets) |

```
node --test tests/            → tests 101 · pass 101 · fail 0 · skipped 0
                                (83 existants + 18 nouveaux)
node --test tests/deck.test.ts→ tests 18 · pass 18 · fail 0
node -e "import('./extensions/deck.ts')" → 29 exports, sans pi
tsc --strict --erasableSyntaxOnly (TS 5.9.3, @types/node) → 0 erreur sur les 2 fichiers
~/.learn-build/               → intact (config.json seul, mtime 12:28 inchangé)
git status                    → extensions/deck.ts + tests/deck.test.ts (neufs), rien d'autre
```

Aucun fichier hors périmètre n'a été modifié (pas `decisions.md`, pas
`THIRD-PARTY-NOTICES.md` : voir §8 pour ce que l'orchestrateur doit y ajouter).

---

## 1. Interface livrée

Contrat de `tasks/p3a-deck.md` respecté à la lettre, plus les types nécessaires :

```ts
deckFilePath(dir?), loadDeck(dir?), saveDeck(db, dir?), conceptsFilePath(dir?)

createLesson(dir, {title, goal?, critique?, project?, tags?}, cwd)
addItems(dir, {lesson_id, flashcards?, quiz?, notes?, changes?, summary?})
completeLesson(dir, {lesson_id, summary?, changes?, concepts?})
answerQuiz(dir, {quiz_id, chosen_index, source?})
takeUnreported(dir)

schedule(card, grade, now?)
dueCards(dir, {limit?, tag?, include_upcoming?, now?})
gradeCard(dir, {card_id, grade})

liveLessons(dir, now?)
progress(dir, now?)
insights(db, now?)                 // port lwc, réutilisé par progress()
lessonScore(db, lessonId)          // port lwc, réutilisé par 4 fonctions

deriveConcepts(db, now?)
writeConcepts(dir, now?)
```

Types exportés : `DeckData`, `Lesson`, `LessonChange`, `LessonNote`, `Card`,
`Quiz`, `QuizAttempt`, `ActivityEntry`, `LessonScore`, `LiveLesson`, `LiveQuiz`,
`DayInsight`, `TopicInsight`, `MemoryBuckets`, `Insights`, `ProgressSummary`,
`ConceptState`, `ConceptLevel`, `Grade`, `QuizKind`, `QuizSource` + les inputs
(`CreateLessonInput`, `FlashcardInput`, `QuizInput`, `NoteInput`, `AddItemsInput`,
`CompleteLessonInput`, `AnswerQuizInput`, `GradeCardInput`, `DueCardsOptions`,
`MissedAnswer`, `UnreportedAnswer`, …). Constantes : `DECK_FILE_NAME`,
`CONCEPTS_FILE_NAME`, `DECK_VERSION`, `MISSED_TAG`, `QUIZ_KINDS`,
`MATURE_INTERVAL_DAYS = 21`, `LEARNING_INTERVAL_DAYS = 3`,
`SHAKY_ACCURACY = 0.6`, `SOLID_ACCURACY = 0.8`.

`lessonScore`/`insights` sont deux fonctions de lwc que le contrat ne nommait pas
mais que `progress`, `completeLesson`, `answerQuiz`, `liveLessons` et le futur
serveur utilisent : les exporter évite de dupliquer la règle de score dans
`server.ts`.

## 2. Port fidèle de `mcp/store.js` (429 l. → sauf agents/mode/CLI)

Tout le reste est porté, expressions JS comprises :

- **SM-2 exact** (`schedule`) : `again` → `lapses+1`, `interval 0`,
  `ease −0.2` borné à 1.3, `due = now + 10 min` ; `hard` → `×1.2`, `ease −0.15` ;
  `good` → `×ease` ; `easy` → `×ease×1.3`, `ease +0.15` ; nouvel intervalle
  `[0,1,1,3]` puis `Math.max(1, round(x*10)/10)`. Subtilité reproduite : le
  facteur `easy` utilise **l'ease d'AVANT** la mise à jour (2.5 × 3.25 = 8.125 → 8.1,
  puis ease 2.65) — c'est ce que fait lwc, un « plus joli » 8.6 aurait été une
  divergence silencieuse. Mutation en place + retour de la carte, comme lwc.
- **Ids** `card_<4 octets hex>`, `quiz_`, `note_`, `lesson_` (`crypto.randomBytes(4)`).
- **Jour UTC** `toISOString().slice(0,10)` (streak et graphique 14 j stables quel
  que soit le fuseau), activité plafonnée à 5000 entrées, kinds
  `lesson|quiz_correct|quiz_wrong|review`.
- **`answerQuiz`** : la seule voie de notation (serveur **et** `lb_answer`) ;
  réponse ratée → carte `front = question`, `back = bonne réponse + explanation`,
  `tags = [...quiz.tags, "missed"]`, `due = now + 10 min`, `fromQuiz = quiz.id`
  (jamais deux cartes pour un même quiz, retry compris) ; `attempts[].reported`
  = `source !== "dashboard"` ; `lesson_score` renvoyé à chaque réponse.
- **`takeUnreported`** : rend les réponses dashboard non rapportées, les marque
  `reported: true` — **jamais deux fois le même item**.
- **`completeLesson`** : `summary`/`changes`/`concepts` s'ils sont fournis (test
  de véracité comme lwc, donc `""` ne remplace pas), `status done`, `missed` =
  premiers essais ratés, score partiel autorisé, `cards` du cours.
- **`liveLessons`** : la plus récente leçon **par projet**, live ou finie depuis
  ≤ 2 h, triée par `updatedAt || createdAt` desc ; vue Live avec `notes`,
  `quizzes`, `cards`, `score`.
- **`insights` / `progress`** : 14 jours, topics triés `accuracy` asc puis
  `answered` desc, buckets mémoire `new/learning(<3)/young(<21)/mature(≥21)`,
  `fixed`, `projects`, `concepts`, `answered14` ; streak qui survit jusqu'au
  jour entier sauté ; `weakest_topics` = top 5 (lapses de cartes + premiers
  essais ratés de quiz, ordre d'insertion stable) ; `recent_lessons` = 5
  dernières, plus récentes d'abord, avec score.
- **Messages de validation lwc** (le modèle les lit) : `"Each flashcard needs
  "front" and "back"."`, `answer_index must be an integer between 0 and N-1.`,
  `chosen_index must be between 0 and N-1.`, `kind must be one of: predict,
  check, diff`, `grade must be one of: again, hard, good, easy`,
  `Unknown quiz_id/card_id "…"`. Une seule adaptation de texte :
  `Unknown lesson_id "…". Call **lb_lesson** first.` (notre outil, pas
  `create_lesson`).

## 3. `concepts.json` — dérivation (doc/06 §concepts)

`deriveConcepts(db, now?)` → `Record<tag, { level, since, firstTry, cards, lapses }>`,
clés **triées** (fichier stable d'un tour à l'autre), tag `missed` exclu.

| Règle doc/06 | Implémentation | Test |
|---|---|---|
| exposé sur les **tags** des cartes **et** des quiz, hors `missed` | union des deux, `MISSED_TAG` filtré comme nom de concept (les miss-cards comptent dans les tags réels du quiz) | #11, #12 |
| `exposed` : ≥ 1 carte/quiz vu, jamais raté en first-try, < 2 reviews | c'est le cas « on vient de le voir » ; c'est aussi le **repli conservateur** d'un tag ni shaky ni mature (voir §4-d) | #11 (`rate-limiting` = l'exemple doc/06 tel quel), #12 |
| `shaky` : ≥ 1 lapse **ou** first-try < 0.6 | `lapses > 0 \|\| (firstTry !== null && firstTry < 0.6)` — 0.6 pile n'est **pas** shaky | #11, #12 |
| `solid` : aucune carte en zone learning (interval < 3) **et** interval max ≥ 21 **et** first-try ≥ 0.8 | les trois, bornes incluses (21 pile et 0.8 pile → solid ; 20.9 et une carte à interval 2 → non) | #11, #12 |
| `since` = jours depuis la première activité du tag | min des `createdAt` cartes/quiz du tag, `max(0, floor((now−t)/jour))` | #11 (12 j), #13 (`writeConcepts` à now+2 j → 2) |
| `firstTry` = taux first-try, `null` si aucune réponse | premiers essais des quiz du tag **+** `card.firstTry` non nul (miss-cards) ; arrondi 2 décimales | #11 (`null`), #12 (0.6 / 0.8 / 0) |
| généré au flush `turn_end`, jamais édité à la main | `writeConcepts` : `loadDeck` → `deriveConcepts` → écriture atomique (tmp+fsync+rename) | #13 |

`cards` = nombre de cartes du tag (miss-cards incluses), `lapses` = somme des
lapses de ces cartes.

## 4. Décisions (à recopier comme **D22** dans `tasks/decisions.md`)

- **a — `dir` en paramètre explicite**, jamais `LEARN_HOME` : requis pour les
  mutateurs (`createLesson(dir, …)`), optionnel avec défaut `learnBuildDir()`
  pour les trois fonctions de chemin/lecture/écriture (`deckFilePath`,
  `loadDeck`, `saveDeck`) et `conceptsFilePath`. Aucun `process.env`, aucun
  `os.homedir()` dans le module (test garde-fou #18) ; les tests injectent
  `fs.mkdtempSync(...)`, donc `~/.learn-build/` réel n'est jamais approché.
  Pas de factory `createDeck(dir)` : un paramètre par fonction est plus simple
  à câbler dans les tools (une fonction = un appel, pas d'état capturé).
- **b — `mode` reste à `config.ts`** : `getMode`/`setMode` exclus. `progress()`
  déclare `mode?: string` (héritage du contrat) mais ne le remplit **jamais** ;
  l'appelant fusionne `loadConfig().mode`. Test #3 : `"mode" in progress()` est
  faux. Agents (`setAgent`/`getAgents`/`agentStamp`) exclus : pas de header
  dashboard lwc chez nous.
- **c — `Card.firstTry`** (notre ajout, doc/06 §Deck) : `null` sur une carte
  normale ; sur une miss-card, la **vraie** première réponse au quiz lié
  (`quiz.attempts[0].correct`), pas « faux » par construction — un quiz répondu
  juste puis retenté faux produit une carte `firstTry: true`. Il alimente le
  `firstTry` des concepts avec les premiers essais des quiz : sans lui, un tag
  qui n'a que des cartes ne pourrait jamais atteindre `solid` (0.8 exige une
  donnée de réponse). **Conséquence assumée** : une question ratée pèse deux
  fois (essai de quiz + carte), ce qui ne fait que tirer le tag vers `shaky`
  (direction correcte) ; documenté dans le module.
- **d — `exposed` est le repli** pour un tag vu qui n'est ni shaky ni mature
  (ex. 2 reviews, interval 10, first-try correct) : doc/06 ne définit que trois
  labels, et « raise slowly » interdit de sur-promettre. Testé (#12 `retried`).
  « zone learning » = toute carte du tag à `interval < 3`, cartes jamais
  révisées incluses (une carte neuve n'est pas consolidée).
- **e — chargement tolérant** (contrat) : deck absent → deck vide **sans rien
  créer** ; deck qui ne parse pas (ou JSON non-objet) → deck vide **et** le
  fichier corrompu est mis de côté en `deck.json.bak`, puis `deck.json.bak.2`,
  `.bak.3`… (une seconde corruption n'écrase pas la première) ; un deck qui
  parse est **réparé champ par champ** (philosophie `config.ts`) au lieu d'être
  jeté — un deck lwc (sans `firstTry`, sans `updatedAt`) est adopté sans perte
  (test #16). Un `deck.json` qui est un dossier n'est jamais déplacé.
- **f — politique d'erreur asymétrique, documentée** : la validation d'INPUT
  lève (comme lwc, la glue attrape) ; `saveDeck` **lève** (le deck est la source
  de vérité, perdre une carte notée en silence est pire qu'une erreur visible,
  et tous les appelants sont des handlers d'outil/dashboard) ; `loadDeck` ne
  lève **jamais** ; `writeConcepts` ne lève jamais (donnée dérivée, régénérée
  au tour suivant — un flush raté ne doit pas casser un tour).
- **g — `takeUnreported` n'écrit que s'il y a quelque chose à rapporter** (écart
  conscient avec lwc) : il tourne dans `before_agent_start`, et une réécriture
  à vide ne doit pas pouvoir échouer (disque en lecture seule) sur un tour qui
  n'a rien à rapporter. Même sortie, même garantie « jamais deux fois ».
- **h — `now` injectable** là où c'est utile aux tests (`schedule`, `dueCards`
  via `opts.now`, `liveLessons`, `progress`, `insights`, `deriveConcepts`,
  `writeConcepts`) ; les mutateurs utilisent `Date.now()` (comme lwc) et les
  tests comparent des écarts (`due − createdAt`), jamais une horloge figée.
- **i — `createLesson(dir, input, cwd)`** : `project = input.project ||
  basename(cwd)`, `cwd` explicite (pas de `process.cwd()` dans un module pur).
  `updatedAt` est posé dès la création (le contrat le rend obligatoire ; lwc
  l'omettait et retombait sur `createdAt` au tri Live).
- **j — mode streams prêts** : écritures toujours `tmp` + `fsync` + `rename`
  (0600), `tmp` supprimé en cas d'échec ; aucune écriture partielle possible
  (test #17 : rename simulé en échec → ancien deck intact, aucun `.tmp`).

## 5. doc/06 relu fonction par fonction

| doc/06 | Où c'est couvert |
|---|---|
| Deck **global** cross-projets, `project = basename(cwd)` | `createLesson`, un seul `deck.json` (test #7, deux projets) |
| Carte `{id, front, back, tags, ease 2.5, interval, due, lapses, firstTry}` | `Card` (+ `lessonId`, `reviews`, `createdAt`, `lastReviewed`, `fromQuiz`) |
| Grading `again` 10 min / `hard` / `good` / `easy`, maturité ≥ 21 j | `schedule` exact, `MATURE_INTERVAL_DAYS`, `progress.cards_mature`, buckets mémoire |
| Question ratée → carte due 10 min (lapse), une seule fois | `answerQuiz` + `fromQuiz` (test #1, #9) |
| Réponse dashboard rapportée au tour suivant, jamais deux fois | `takeUnreported` (test #4) |
| Notation **côté serveur** (serveur et `lb_answer` appellent la même fonction) | `answerQuiz` est la seule voie de notation |
| La bonne réponse n'est **jamais** envoyée avant la réponse | `liveView` : `answered: null` tant que `attempts` est vide ; `answerIndex` absent du JSON live (test #4) |
| « Questions non répondues restent ouvertes » | `answered: null` persistant, pas de timeout dans le module |
| Onglet Live : notes, predict/check/diff, walkthrough `{file, what, why}` | `liveLessons` (notes, `kind`, `changes`) |
| Onglet Review : cartes dues | `dueCards` (tag/limite/upcoming) |
| Onglet Lessons/Progress : historique, 14 j, streak, topics weakest-first, buckets | `progress` + `insights` |
| `concepts.json` généré au flush `turn_end` | `writeConcepts` |
| exposed/shaky/solid + `since` + `firstTry` null | `deriveConcepts` (§3) |
| Le message de restauration liste les `shaky` (max 5) | donnée disponible (`deriveConcepts`) ; la sélection max 5 appartient à `restore`/`index.ts` (hors périmètre) |
| Widget : « deck : 3 dues (prochaine: …) » | `progress().cards_due` + `dueCards(dir, {limit:1})` (phase 3-b) |
| Rappel des dues 1×/session, jamais au milieu d'une tâche | glue `index.ts` (phase 4) |
| Serveur HTTP, onglets, dashboard.html | hors périmètre (phase 3-c) |

## 6. Les 18 tests

Portés (mêmes assertions que `learn.test.js`) :

1. **lesson → quiz → miss devient flashcard → complete** : `created_flashcard`,
   pas de doublon au retry, `due − createdAt = 10 min`, tags + `fromQuiz` +
   `firstTry: false`, score `{answered 2, correctFirstTry 1, total 2}`,
   `chosen_index 9` et `Unknown lesson_id` lèvent.
2. **intervalles SM-2 croissants + `again` reset** : 1 → 2.5 → 8.1 (ease 2.65) →
   `again` : interval 0, lapses 1, ease 2.45, due 10 min ; `hard` ×1.2 ;
   plancher ease 1.3 ; grade inconnu lève.
3. **cartes dues + progress** : la miss-card de 10 min n'est pas due, upcoming
   ≥ 2, `lessons 1`, `first_try_accuracy 50`, `streak_days 1`,
   `weakest_topics ["security"]`, **pas de clé `mode`**.
4. **leçon live sans fuite + réponses dashboard rapportées une fois** : kinds
   predict/diff, `answered: null`, `answerIndex` absent du JSON, `takeUnreported`
   une seule fois, réponse chat non re-rapportée, fin de leçon : `missed`,
   `cards 1`, visible 2 h puis disparue à +3 h.
5. **insights** : topic faible en tête (accuracy 0), 14 jours, aujourd'hui
   correct+raté, buckets, `fixed` +1 après retry, `now` après retry, `accuracy`
   qui reste honnête.
6. **une leçon live par projet**, la plus récente gagne.

Ajoutés (doc/06 / doc/10 §Phase 3) :

7. **cross-projets** : deux leçons de deux projets dans **un seul** `deck.json`,
   cartes étiquetées, `insights.projects 2`, concepts des deux, `lesson` résolu
   par carte, Live = 2 projets.
8. **`gradeCard`** : interval 1 j + `next_due` ISO, `reviews`/`lastReviewed`
   persistés, bucket learning, `again` → 10 min + `lapses 1`, 2 activités
   `review`, ids inconnus et grade invalide lèvent.
9. **`dueCards`** : pas due avant 10 min, due pile à 10 min, tri par échéance,
   titre de leçon, filtre de tag, limite.
10. **la validation lève et n'écrit rien** (deck octet pour octet identique
    après 10 appels invalides).
11. **concepts doc/06** : solid (5 cartes, max 90 j, since 12, firstTry 1),
    shaky (2 lapses + premier essai raté, since 3), exposed (l'exemple
    `rate-limiting` : 1 carte, `firstTry: null`, since 0), clés triées.
12. **concepts bornes** : 0.8/21 pile = solid ; 20.9 = exposed ; une carte à
    interval 2 bloque solid ; 0.6 pile n'est pas shaky ; tag `missed` jamais un
    concept ; carte firstTry=false → shaky ; repli conservateur.
13. **`writeConcepts`** : fichier = `deriveConcepts(loadDeck())`, shaky, pas de
    `missed`, deck non réécrit, aucun `.tmp`, aucune option de quiz dans le
    fichier ; un second flush à +2 j recalcule `since` depuis le deck.
14. **deck corrompu** : vide + `deck.json.bak` avec le contenu exact ; seconde
    corruption → `.bak.2` et premier snapshot conservé ; écriture normale ensuite.
15. **chargement tolérant** : deck absent → vide sans rien créer ; deck
    édité à la main réparé champ par champ (leçon sans id jetée, `cards`
    non-tableau → `[]`, activité invalide jetée, pas de `.bak`).
16. **deck lwc adopté** : sans `firstTry` (→ `null`) ni `updatedAt` (→
    `createdAt`), pas de `.bak`, carte importée due, note OK, concept exposé.
17. **atomicité** : pas de `.tmp`, relecture identique après save ; rename
    simulé en échec → `saveDeck` lève, `.tmp` nettoyé, ancien deck intact.
18. **garde-fou de pureté** : `deck.ts` (code, commentaires retirés) importe
    `learnBuildDir` depuis `./config.ts`, n'utilise ni `node:os`, ni `homedir`,
    ni `process.env`/`LEARN_HOME`, ni `pi` ; mutateurs à `dir` explicite.

Isolation : un `mkdtempSync` partagé pour les trois premiers tests (comme lwc,
qui partage son store), un dossier neuf par test ensuite (aucune dépendance à
l'ordre), tout supprimé en `t.after`.

## 7. Constat de robustesse (vérifications hors suite)

- Deck **vide** : `progress`, `insights`, `dueCards`, `liveLessons`,
  `deriveConcepts`, `takeUnreported` → valeurs vides cohérentes, aucune écriture.
- `deck.json` qui est un **dossier** : deck vide, dossier laissé en place.
- `writeConcepts` dans un dossier **lecture seule** : aucune exception.
- **5000 cartes** (50 tags) : `deriveConcepts` en 4 ms — pas de `Math.min(...spread)`
  sur les tableaux du deck (boucle), donc pas de limite de pile.
- Le deck réel `~/.learn-build/deck.json` n'existe pas et n'a pas été créé.

## 8. Écarts / points pour l'orchestrateur (hors périmètre, non modifiés)

1. **`tasks/decisions.md`** : ajouter **D22** = §4 a-j (le module y renvoie).
2. **`THIRD-PARTY-NOTICES.md`** dit encore de learn-with-claude « *Not ported
   yet; planned for a later phase* » (§« What is adapted from each source ») :
   à corriger à la release (le code et `mcp/store.js` sont maintenant portés
   par `extensions/deck.ts`). Fichier hors de mon périmètre.
3. **Règle de couverture « concept nommé → ≥ 1 carte taguée »** (doc/06 §Deck) :
   `deck.ts` **stocke** `lesson.concepts` (`CompleteLessonInput.concepts`) mais
   ne crée pas de carte tout seul — c'est le rôle de `lb_lesson`/`lb_items`
   (glue) de vérifier, au Design checkpoint, que chaque concept a une carte
   taguée. Non implémenté ici (pas dans l'interface demandée) ; à câbler avec
   `capture.ts`/`index.ts`.
4. **Restore des `shaky` (max 5)** : les données sont prêtes
   (`deriveConcepts`), la sélection et le message appartiennent à
   `restore.ts`/`index.ts` (phase 4).
5. **`mode` dans `progress()`** : la glue widget/dashboard doit fusionner
   `{ ...progress(dir), mode: loadConfig().mode }` — le module ne le fait pas
   (décision b).
6. **Widget** (phase 3-b) : `progress().cards_due` pour le compte,
   `dueCards(dir, {limit: 1})` pour « prochaine », `liveLessons(dir)[0]?.title`
   pour « leçon ».
7. **Serveur** (phase 3-c) : `answerQuiz` est la seule voie de notation, et
   `liveLessons()` est la vue Live prête (aucune fuite de `answerIndex` avant
   réponse) — ne pas reconstruire une seconde logique de score.
8. **Deck lwc existant** (utilisateurs de learn-with-claude) : adopté tel quel
   par `loadDeck` (test #16) ; seules les miss-cards importées restent sans
   `firstTry` (l'information n'existait pas) → `null`, donc les concepts
   correspondants ne peuvent pas être `solid` tant qu'une carte de miss a un
   `firstTry` nul… c'est le comportement voulu (« ne jamais sur-promettre »).
