# 06 — Dashboard & SM-2

> Spécification v0.1. Source : learn-with-claude (`mcp/store.js`, `dashboard.html/js`, ~429 lignes réutilisées presque telles quelles) + widget pi (brique neuve).

## Serveur (pattern pi-teach)

- HTTP **in-process dans l'extension**, bind `127.0.0.1` uniquement ; port par défaut **4747** + balayage (10 ports) si occupé ; `server.unref()` ; close sur `session_shutdown` ; check `Origin` sur les POST ; token aléatoire dans l'URL en option paranoïa.
- Page unique `dashboard/dashboard.html` (HTML + fetch, zéro dépendance, zéro build).
- Démarrage auto à `session_start` **uniquement si le compagnon est actif** (`config.mode !== "off"`) ; en mode off, démarrage manuel via `/compagnon dashboard`.
- Auto-open du navigateur 1×/session au lancement si `dashboard.autoOpen` (**défaut false**) + mode TUI + UI dispo + aucun onglet viewer actif ; sinon lien seul (widget TUI / notify RPC / texte). Ouverture manuelle à tout moment : `/compagnon dashboard open` (navigateur système si une UI existe, indépendamment de `autoOpen`).

## Onglets

| Onglet | Contenu |
|---|---|
| **Live** | Leçon en cours : notes de concept, questions predict (avant le code), `check` (concept), `diff` (sur le vrai diff), walkthrough `{file, path:line, what, why}` |
| **Review** | Cartes dues ; grading local touches 1–4 (again/hard/good/easy) |
| **Quiz** | Questions de leçon, retry/filter ; réponses restées ouvertes si non répondues |
| **Lessons** | Historique par projet |
| **Progress** | Résumé, activité 14 jours, streak, topics **weakest-first**, « force mémoire » (new / learning < 3 j / young < 21 j / mature ≥ 21 j) |

**Invariants (tests obligatoires)** : grading **côté serveur** ; la réponse correcte **n'est jamais envoyée avant** la réponse de l'utilisateur ; « Questions the user hasn't answered yet stay open » ; la session n'attend jamais une réponse dashboard (couper le navigateur en milieu de leçon → le build continue, le recap rend le score partiel).

## Deck SM-2 global (`~/.compagnon/pi/deck.json`)

- **Global** : cartes, quiz, tags et stats agnostiques du projet ; les leçons portent `project` = basename(cwd). Cross-projets par construction.
- Carte : `{ id, front, back, tags[], ease: 2.5, interval, due, lapses, firstTry }`.
- Grading : `again` (due 10 min) / `hard` / `good` / `easy` ; maturité ≥ 21 jours.
- **Une question ratée devient une carte due dans 10 min** (lapse) ; un concept nommé dans un Design checkpoint devient ≥ 1 carte taguée (règle de couverture).
- Réponses faites dans le dashboard : notées serveur, **rapportées au tour suivant** via `before_agent_start` — « N réponses : X correctes. Missed: "…" → clarifie en UNE phrase. » (`takeUnreported()` : jamais deux fois le même item).
- Review en chat : skill `compagnon-review` (mode inline) — mêmes grades.

## `concepts.json` (remplace le wiki learn-wiki)

Généré (jamais édité à la main) au flush `turn_end` à partir du deck :

```jsonc
{
  "sql-indexes":   { "level": "solid",   "since": 12, "firstTry": 0.86, "cards": 5, "lapses": 0 },
  "react-effects": { "level": "shaky",   "since": 3,  "firstTry": 0.40, "cards": 3, "lapses": 2 },
  "rate-limiting": { "level": "exposed", "since": 0,  "firstTry": null, "cards": 1, "lapses": 0 }
}
```

Règles de dérivation (les données d'abord, le label ensuite) :
- **exposed** : ≥ 1 carte/quiz vu, jamais raté en first-try, < 2 reviews.
- **shaky** : ≥ 1 lapse **ou** first-try < 0.6.
- **solid** : aucune carte du tag en zone learning **ET** interval max ≥ 21 j **ET** first-try ≥ 0.8. (« lower fast, raise slowly » obtenu gratuitement via SM-2.)

Utilisation : le message de restauration liste les `shaky` (max 5) → l'IA vise le gap ; les `solid` ne sont jamais re-expliqués du bas. Pas de re-explain des concepts solid ; pas de survol des shaky.

## Widget TUI (`ctx.ui.setWidget("compagnon", …)`, placement `belowEditor`)

Lignes RPC-safe (strings simples) :
```text
compagnon ▸ étape 4/… · level 1 · gate off
deck: 3 dues (prochaine: react-effects) · leçon: Sessions · progress: 12 cartes
dashboard: http://127.0.0.1:4747
```
Rafraîchi sur `turn_end`. En RPC : même appel `setWidget`, fire-and-forget (info via
events, cf. doc/08) ; en print/JSON : no-op silencieux.

## Rappel des cartes dues
**Une fois par session**, à une pause naturelle, **jamais au milieu d'une tâche** — une ligne : « 3 cartes dues dans le dashboard (Review). » Jamais de quiz lancé par le LLM sans demande.
