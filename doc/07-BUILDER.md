# 07 — Le builder (3 niveaux)

> Spécification v0.1. Contrat commun : **étape approuvée → code écrit → diff + rapport → l'humain valide.** Seul l'exécutant change.

## Sélection de l'adaptateur

`/compagnon builder auto|hc|subagent` (défaut **auto**) :
1. `hc` dispo (binaire joignable) → niveau 1.
2. Sinon → niveau 2 (subagent bundlé).
3. Aucun spawn possible (sandbox extrême, headless verrouillé) → niveau 3 (inline, équivalent dial 1).

## Niveau 1 — terminal hc (défaut si dispo)

```sh
hc run --bg --name compagnon-builder-<N> \
```sh
hc run --bg --name compagnon-builder-<N> \
  --label herdr.space=<sp> --label herdr.tab=<tb>   # optionnel, affichage pane Herdr
  --cwd <repo> \
  pi -ne --provider <session> --model <session> "Implémente UNIQUEMENT cette étape approuvée : <étape>. Ne touche à rien
      d'autre. Lance les tests. Termine par un résumé (fichiers, décisions,
      tests/résultats)."
```
- `-ne` : le builder ne charge JAMAIS l'extension (le gate ne peut pas le bloquer, pas de
  récursion) ; provider+ modèle hérités de la session du teacher (pas le défaut de
  l'agent dir). Lecture du résultat par l'extension : `hc wait` + `hc get --json` +
  `hc read --json` (API CLI JSON, jamais d'écran) — pas de `hc send`.
- `hc wait compagnon-builder-<N>` (jamais de sleep) → `git diff` côté agent principal → **rapport d'implémentation** → validation humaine.
- Sans herdr-app : fonctionne en CLI (`hc wait`/`hc read`), invisible en pane.
- Les labels `herdr.space`/`herdr.tab` ne sont **que** de l'affichage : aucun code hc ne les interprète comme de la logique ; ignorés silencieusement ailleurs. **Le cœur ne dépend jamais de herdr-app.**
- Cleanup : après CHAQUE run (kill+rm fire-and-forget) et au `session_shutdown` ; timeout global 15 min → kill + étape re-pending.
- Nommage `compagnon-builder-<pid>-<N>` : le pid rend le nom unique par process (deux
  sessions simultanées ne peuvent jamais kill+rm le terminal de l'autre, audit
  V2) ; `<N>` incrémente par session.

## Niveau 2 — subagent pi bundlé (zéro dépendance externe)

L'extension embarque son **propre** spawner (pattern copié de `examples/extensions/subagent`, ~100 lignes) — l'exemple n'a **pas** besoin d'être installé :

```ts
spawn(piBinaire, [
  "--mode", "json", "-p", "--no-session",
  "--append-system-prompt", "<tmp>/compagnon-builder.md",   // prompt système du builder
  "--tools", "read,write,edit,bash,grep,find,codemode",  // il peut coder (+ codemode pour le batching JS)
  "--model", <modèle du builder>,                     // hérité par défaut
  "Implémente UNIQUEMENT cette étape approuvée dans <repo> : <étape> ... "
])
```
- Détection du binaire pi : `process.execPath`/`argv[1]` (avec le cas binaire compilé Bun) — port exact de `getPiInvocation()`.
- Sortie NDJSON (`--mode json`) parsée → résumé + usage → diff → validation. Abort (Ctrl+C) → SIGTERM puis SIGKILL (5 s).
- `compagnon-builder.md` (embarqué) : « Tu es le builder de pi-compagnon. Implémente l'étape fournie, dans le repo fourni, **uniquement** cette étape. Lance les tests si possible. Termine par : fichiers modifiés, décisions prises, tests + résultats. N'engage aucune conversation pédagogique. »

## Niveau 3 — agent principal inline

L'agent principal écrit lui-même (déjà le comportement dial 1 sans builder). Utilisé seulement si aucun spawn possible.

## Pendant le build

- **Gate armé côté agent principal** (si on) : plus de conflits de fichiers ; l'approbation est scopée à l'étape.
- Le **teacher** (le principal) prépare en parallèle : leçon, cartes, questions predict-first — l'apprentissage ne ralentit pas le build.
- Le rapport du builder est reformulé en **✦ Implementation report** (quoi/où/comment/pourquoi + tests réels) avant validation humaine — jamais le diff brut seul.

## Échecs

| Cas | Comportement |
|---|---|
| Builder échoue / exit ≠ 0 | Erreur préservée (stderr), l'étape redevient en attente, checkpoint re-présenté |
| hc kill de l'utilisateur | Idem : rien de validé, diff non présenté |
| Deux étapes successives | Un builder à la fois ; séquentiel ; jamais deux builders sur le même repo en // |
