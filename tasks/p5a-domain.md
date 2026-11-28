# Phase 5 — `reference/domain-lexicon.md` + champ `Domain` + `domain-map.md`

Tu es le WORKHORSE de **pi-learn-build**. Le package enseigne le build par
l'IA ; la phase 5 l'étend aux domaines NON-développement (écrire une nouvelle,
musique, jeu de société…) : « session écrire une nouvelle : checkpoints
adaptés, cartes SM-2 hors code, aucun vocabulaire dev imposé » (doc/10).

## Contrat à lire AVANT d'écrire

1. `doc/10-PHASES-ET-CRITERES.md` §Phase 5 (les 3 livrables + le critère).
2. `doc/00-VISION.md` (le heart du produit : l'humain conçoit/valide,
   l'IA écrit — VRAI pour tout artefact, pas seulement le code).
3. `doc/02-CHECKPOINTS.md` + `skills/learn-build/behavior.md` (les
   checkpoints existants : à adapter, pas à réinventer).
4. `skills/learn-build/state-templates.md` (profile.md, project-map.md :
   mêmes formats, tu ajoutes Domain + domain-map.md).
5. `skills/learn-build/onboarding.md` (questions une à une).

## Livrable 1 : `reference/domain-lexicon.md` (nouveau, anglais)

Guide de traduction dev→domaine, lu par le modèle quand le domaine n'est
pas le logiciel. Structure :
- **Principe** : jamais imposer le vocabulaire dev ; enseigner les MÊMES
  idées (structure, itération, validation, dette, tests) avec les mots du
  domaine de l'apprenant ; une carte SM-2 doit être compréhensible par un
  pair du domaine, sans traduction.
- **Table de correspondance** (annexe, purement indicative) : concept
  engineering → exemple fiction/écriture → exemple générique : p.ex.
  architecture → structure narrative/plan d'ensemble ; module → chapitre,
  scène ; refactor → révision restructurante ; test → relecture de
  cohérence, lecture à voix haute ; bug → incohérence, trou d'intrigue ;
  review → atelier de lecture ; version/commit → brouillon daté ;
  spec → synopsis ; API/contrat → règles du monde diégétique ; dette →
  incohérences laissées en attente. Ajoute 2-3 exemples d'autres domaines
  (musique, jeu de société) pour montrer la MÉTHODE (traduire, pas
  transposer).
- **Checkpoints adaptés** : Build checkpoint = question de méthode du
  domaine (comment le découper, quoi valider d'abord) ; Design checkpoint =
  décision de conception de l'ARTEFACT (plan de chapitres, règles du jeu) ;
  Implementation checkpoint = approbation d'écrire/draft l'étape — MÊME
  contrat, MÊMES promesses, mots du domaine. Le gate mécanique ne change
  pas : il protège l'artefact (fichiers) exactement pareil.
- **Dial en termes du domaine** : les niveaux restent « qui écrit quoi » ;
  traduire le vocabulaire des niveaux (body = passage rédigé, pas « corps
  de fonction »).
- **Deck** : leçon/cartes/quiz sur les concepts DU domaine (structure
  d'intrigue, tempo, cohérence de personnage) — jamais sur la syntaxe JS.
- **Ce qui ne change JAMAIS** : une étape approuvée → l'IA écrit → diff +
  rapport → l'humain valide ; pending ≠ approbation ; le vocabulaire
  technique n'est introduit que si l'apprenant le demande ou en a un
  besoin démontré.

## Livrable 2 : champ `Domain` (state-templates.md + onboarding.md)

- profile.md : ligne `Domain: <domaine>` (défaut `software development`)
  placée avec le niveau/le style ; consigne de mise à jour en place.
- onboarding.md : UNE question optionnelle de plus, au bon endroit (après
  le style d'apprentissage) : « What are you building in? — e.g. fiction
  writing, music, software » — réponse en texte libre, jamais un blocage.
- SKILL.md : une ligne dans le flux : si `Domain` ≠ software → lire
  `reference/domain-lexicon.md` (chemin absolu du package via SKILL.md) et
  adapter vocabulaire/checkpoints/cartes.

## Livrable 3 : `domain-map.md` (template + règle)

- Template dans state-templates.md (créé UNIQUEMENT si Domain ≠ software) :
  `# Domain Map` + sections `## <concept domaine> ↔ <idée engineering>`
  avec 1-3 lignes chacune ; mis à jour en place, consolidé, comme
  project-map.md.
- behavior.md : règle de maintenance — quand tu enseignes une idée
  engineering via une analogie domaine, enregistre la paire dans
  domain-map.md ; le restore liste domain-map.md avec les autres fichiers
  d'état.

## Contraintes

- Markdown pur ; anglais ; TOUTES les modifications dans
  `reference/domain-lexicon.md` (nouveau), `skills/learn-build/SKILL.md`,
  `skills/learn-build/behavior.md`, `skills/learn-build/onboarding.md`,
  `skills/learn-build/state-templates.md`. RIEN dans `extensions/`, RIEN
  dans `doc/` (l'orchestrateur réconcilie). Pas de sous-agents, pas de hc.
- Cohérence : le checkpoint « Implementation » garde son nom d'outIL
  lb_question (le tool ne change pas) — seule la FORMULATION s'adapte.

## Auto-vérification

Relis doc/02 (promesses des checkpoints) face à chaque adaptation : la
promesse doit être INTACTE. `node --test tests/` doit rester 161/161 (rien
ne touche au code).

## Rapport

`hc send t22 "p5a: domain-lexicon + Domain + domain-map livrés + écarts"`.
