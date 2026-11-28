# p5a — rapport : `reference/domain-lexicon.md` + champ `Domain` + `domain-map.md`

Statut : **livré — suite complète 161/161** (`node --test tests/`), aucun code touché.
Fichiers modifiés : `reference/domain-lexicon.md` (nouveau), `skills/learn-build/SKILL.md`,
`skills/learn-build/behavior.md`, `skills/learn-build/onboarding.md`,
`skills/learn-build/state-templates.md`. Plus ce rapport (`tasks/p5a-report.md`).
Rien dans `extensions/`, rien dans `doc/`. Aucun sous-agent, aucune délégation hc
(seul le rapport final `hc send t22` est envoyé, comme demandé par l'orchestrateur).

## Livrable 1 — `reference/domain-lexicon.md` (217 lignes, anglais, markdown pur)

Sections, dans l'ordre demandé :

1. **The principle** — jamais de vocabulaire dev imposé ; les MÊMES idées
   (structure, itération, validation, dette, tests) avec les mots du domaine ;
   une carte SM-2 doit être compréhensible par un pair du domaine sans traduction ;
   domaines mixtes (fiction + site) ; vocabulaire technique seulement sur demande ou
   besoin démontré ; langue de session = langue de l'apprenant.
2. **Mapping table (appendix — purely indicative)** — concept engineering →
   exemple fiction/écriture → générique : architecture, module, refactor, test, bug,
   review, version/commit, spec, API/contrat, dette, dépendance.
3. **Worked examples — the method, not the table** — musique et jeu de société,
   chacun avec sa table (structure, module, refactor, test, bug, review, version,
   spec, contrat, dette) + une carte SM-2 exemple qui ne contient aucun nom
   engineering (« Verse–chorus–bridge with the bridge only once… »,
   « Runaway leader in a 4-player prototype… »). Les quatre gestes de la méthode
   (nommer l'artefact, nommer structure/contrôles/historique du domaine, nommer
   l'idée enseignée, choisir le mot de l'apprenant et dire où l'analogie s'arrête)
   sont explicités.
4. **Adapted checkpoints — same contract, domain words** — Build = question de
   méthode du domaine (ouverte, pas d'options numérotées) ; Design = décision de
   l'ARTEFACT (plan de chapitres, POV, règles du monde, condition de victoire) avec
   résumé + trade-offs + **Proposed additions** + `Confirm and continue` / `Discuss` ;
   Implementation = approbation d'écrire/draft l'étape avec scope + check prévu,
   mêmes options, même budget ; Implementation report (quoi/où/comment/pourquoi +
   contrôles réellement exécutés, dire ce qui n'a pas tourné) ; System check.
   Noms et labels `✦ <Type> : <description>` listés comme invariants.
5. **The mechanical gate does not change** — gate identique : write bloqués sans
   approbation, budget, deny reason, exemptions `.vibe-wise/**` et
   `~/.learn-build/**`, `ship`/`gate off` ; l'artefact (manuscrit, règles, paroles)
   est un fichier normal donc gaté ; à ≥3 le shape-check coarse tourne **tel quel**
   (markdown/texte : lignes ajoutées, 40 ; code : statements par corps) — donc un
   gros dump de prose est refusé exactement comme un gros corps de fonction, et
   c'est la formulation du checkpoint qui porte la frontière de niveau, pas une
   heuristique de domaine. Le guide dit aussi de ne pas « adapter » le gate.
6. **Dial in domain terms** — 0–5 en « qui écrit quoi », avec level 3 = squelette
   (plan, beats, song map, squelette de règles) et bodies = passages rédigés,
   mélodies, texte final — jamais « function body ».
7. **Deck, lessons and quizzes** — concepts DU domaine (structure d'intrigue, POV
   et cohérence, tempo, cohérence de personnage, motif/variation, changement de
   tonalité, tension de boucle de jeu, runaway leader, clarté des règles) ; jamais
   de syntaxe JS/npm/git, même en warm-up ; predict-first avant la fabrication,
   check/diff sur l'artefact réel, cartes atomiques compréhensibles par un pair,
   grading via `lb_answer`/dashboard, `lb_lesson complete` attend une carte par
   concept nommé.
8. **Recording the analogies: `domain-map.md`** — renvoi au template + règle.
9. **What never changes** — étape approuvée → l'IA écrit → diff + rapport →
   l'humain valide ; pending ≠ approbation (restart/compaction/ré-invocation/
   « continue ») ; l'apprenant possède le design, pas d'options numérotées sur une
   question de raisonnement ; propositions ≠ décisions ; notes honnêtes ; le
   learning ne bloque pas le build ; vocabulaire technique sur demande seulement.
10. **Before you send a checkpoint** — 4 questions de contrôle (noms compris par un
    pair ; décision sur l'artefact ; cartes autonomes ; nom/outil/promesse intacts).

## Livrable 2 — champ `Domain`

- `state-templates.md` : `Domain: software development` dans le template
  `profile.md`, sous `## Preferences` (avec le style/les préférences, comme demandé),
  + un paragraphe de contrat : nomme ce que l'apprenant construit, valeur par défaut
  `software development`, **ligne absente = software development** (aucune réécriture
  des notes existantes), mise à jour en place, et renvoi au lexique quand ≠ software.
- `onboarding.md` : UNE question optionnelle en texte libre, placée après l'étape
  Préférences (et après les questions de style quand ils personnalisent) :
  « What are you building in? — e.g. fiction writing, music, software ».
  Jamais un picker, jamais un blocage ; `software development` si skip ou si
  `Building:` le dit sans ambiguïté (novel, album, roguelike) ; réponse modifiable
  en chat ; si ≠ software → lire le lexique avant le premier checkpoint et créer
  `domain-map.md`. Les noms de checkpoint, le contrat `lb_question`, le gate et la
  boucle de validation sont explicitement déclarés inchangés.
- `SKILL.md` §Resume : la ligne de flux demandée — lire `profile.md`,
  `project-map.md` et `domain-map.md` s'il existe, puis si `Domain` ≠ software
  (ligne absente = software) lire
  `[domain-lexicon.md](../../reference/domain-lexicon.md)` avant le premier
  checkpoint et l'appliquer au vocabulaire des checkpoints, leçons et cartes.
  Le chemin est **résolu depuis le dossier du skill** (`../../reference/…`) : pi
  fournit le chemin absolu du skill au modèle (`docs/skills.md` : « Pi tells the
  model where the skill lives »), donc pas de chemin machine codé en dur (une
  install npm/git resterait valide). Le fichier vit bien à la racine du package
  (`reference/`), qui est aussi ce que dit le lexique.
- `SKILL.md` §State : la liste des notes inclut `domain-map.md` (uniquement si
  `Domain` ≠ software) et « Create only the files described in state-templates.md
  — the three core notes, plus `domain-map.md` under the same condition ».

## Livrable 3 — `domain-map.md`

- `state-templates.md` : section template `# Domain Map` + sections
  `## <domain concept> ↔ <engineering idea>` (1–3 lignes : ce que c'est dans le
  domaine, l'idée engineering portée, l'exemple de l'apprenant, où l'analogie
  s'arrête). Créé **uniquement si `Domain` ≠ software** ; avant la première paire le
  fichier est le seul header `# Domain Map` (jamais de paires fictives).
  Règles : forme de titre exacte (terme domaine d'abord, une flèche, idée
  engineering ensuite) pour rester greppable ; 1–3 lignes ; mise à jour en place et
  consolidation comme `project-map.md` (pas d'historique, pas de doublon renommé) ;
  une paire seulement après l'avoir enseignée sur l'artefact réel et utilisée par
  l'apprenant, jamais de pré-remplissage, jamais une analogie de l'IA présentée comme
  le modèle de l'apprenant, paire rejetée supprimée ; artefact changé → paires
  révisées ; retour à software → carte inutilisée, on le dit et on la retire si
  l'apprenant est d'accord ; reset → la carte survit aux 3 notes, donc preuve
  périmée à re-dériver.
- `behavior.md` : nouvelle section « Other domains (`Domain` is not software
  development) » — lire le lexique avant le premier checkpoint ; noms de checkpoint,
  contrat `lb_question`, approbation, gate, boucle de validation inchangés, seule la
  formulation change (artefact au lieu du code, passage rédigé au lieu du corps de
  fonction, read-through/playtest au lieu du test) ; règle de maintenance : chaque
  idée engineering enseignée par analogie de domaine, une fois utilisée par
  l'apprenant, devient UNE paire dans `.vibe-wise/domain-map.md`, mise à jour en
  place et consolidée, sans pré-remplissage ; **le restore liste `domain-map.md`
  avec les autres fichiers d'état** quand il existe.
- `SKILL.md` et le lexique renvoient au template et à la règle.

## Auto-vérification — doc/02 face aux adaptations

Promesses relues une à une ; **aucune affaiblie** :

| doc/02 | Adaptation | Promesse |
|---|---|---|
| Build = question ouverte sur l'approche, non autorisant | question de méthode du domaine, en chat, sans options numérotées | intacte |
| Design = résumé + trade-offs + Proposed additions + Confirm/Discuss, n'autorise aucun code | décision de l'artefact, mêmes éléments, `Confirm and continue`/`Discuss` | intacte (et wording `does not authorize writes` remplace `code changes`) |
| Implementation = changements prévus + scope + tests, `Implement this step`/`Discuss`, porte unique | draft de l'étape + scope + check prévu, mêmes options/outil/budget/approbation | intacte |
| Implementation report = quoi/où/comment/pourquoi + tests réels | mêmes champs sur l'artefact + contrôles réellement exécutés, dire si non exécutés | intacte |
| System check aux jalons | aux jalons de l'artefact (arc, mécanismes, mix) | intacte |
| Règles 5–8 (pending ≠ approbation, scope convenu seul, raisonnement en chat/picker pour confirmations, résumé avant picker) | reprises mot pour mot dans « What never changes » / « Adapted checkpoints » | intactes |

Vérifications mécaniques : `node --test tests/` → **161/161**, 0 fail (aucune
modification de code). Liens markdown relatifs vérifiés (les 7 liens des fichiers
touchés résolvent). Pas de vocabulaire dev imposé dans le parcours fiction : le
parcours checkpoints/cartes du lexique n'utilise que des mots de domaine ; les mots
engineering n'apparaissent que dans la colonne « ne pas dire » ou la table de
correspondance. Le gate est décrit tel qu'implémenté (constantes vérifiées dans
`dial.ts` : `SHAPE_MAX_FILE_LINES = 40` pour `.md/.txt`, `SHAPE_MAX_STATEMENTS = 3`
pour le code).

## Écarts (documentés, assumés)

1. **`extensions/restore.ts`** : le message de restauration nomme `profile.md`,
   `project-map.md`, `progress.md`, **pas `domain-map.md`**. Interdit de toucher
   `extensions/` ici : la liste est portée par `SKILL.md` §Resume, que le message
   désigne comme guide (« SKILL.md links behavior.md »). À réconcilier côté
   orchestrateur si la parité littérale est voulue (une clause, 3 lignes).
2. **`extensions/reset.ts`** : `NOTE_NAMES`/`freshTemplates()` ne couvrent que les 3
   notes ; `domain-map.md` survit donc à un reset. Traité sans code : documenté comme
   preuve périmée à re-dériver (state-templates.md), et le profil frais sans ligne
   `Domain` retombe sur le défaut documenté. Ajouter la carte au reset = décision
   extensions, hors périmètre.
3. **`doc/` non touchés (par contrat)** : `doc/09` arborescence n'a pas `reference/` ;
   `doc/03` (tableau des emplacements), `doc/01` (liste du restore) et `README.md`
   (tableau `.vibe-wise/`) ne mentionnent pas `domain-map.md`. À réconcilier.
4. **`behavior.md` au-delà du strict minimum demandé** : trois retouches de
   formulation dans le checkpoint lui-même (`does not authorize code changes` →
   `writes` ; `specific code changes` → `specific changes` ; description de l'option
   « write the code for this step » → « write this step »), sinon behavior.md imposait
   du vocabulaire dev dans l'outil même qui définit le checkpoint. Les labels cités
   par doc/01 et doc/02 (`Implement this step`, `Discuss`) sont inchangés. Plus la
   section « Other domains » qui porte la ligne demandée (pointeur lexique + règle
   `domain-map.md` + restore).
5. **Placement de `Domain`** : sous `## Preferences` (avec le style), pas dans
   `## Project` — conforme à la consigne « avec le niveau/le style ». Ligne absente =
   `software development` (notes existantes et profil frais de reset).
6. **Frontmatter `SKILL.md`** : `description: … the AI writes the code` laissé tel
   quel (routage/discovery, pas le dialogue de session) ; à trancher à la
   réconciliation doc si l'orchestrateur veut une description domain-neutre.
7. **Incohérence préexistante repérée, non introduite** : `SKILL.md` §Resume dit
   encore « Nothing restores automatically in this phase: there is no session hook »
   alors que §Scope et la phase 1 décrivent le restore automatique. Non touché (hors
   tâche) ; à corriger à la réconciliation.
8. **Dérive à surveiller** : le lexique cite la limite « 40 lignes ajoutées » du
   shape-check markup ; si `SHAPE_MAX_FILE_LINES` change, mettre le lexique à jour
   (lien doc↔constante à garder à la release).

## Non fait (volontairement)

Aucune session « écrire une nouvelle » jouée (c'est le test de l'orchestrateur,
doc/10 §Phase 5) : le livrable est le guide + le champ + le template, pas la preuve
E2E. Aucun fichier `extensions/` ou `doc/` modifié, aucun `package.json` modifié
(`reference/` n'est pas une entrée pi : le fichier est lu par chemin depuis le skill).
Aucun sous-agent, aucun terminal hc créé.
