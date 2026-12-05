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
  --label herdr.space=<sp> --label herdr.tab=<tb>   # optionnel, affichage pane Herdr
  --cwd <repo> \
  pi -na --agent-dir <tmp> --provider <session> --model <session> "Implémente UNIQUEMENT cette étape approuvée : <étape>. Ne touche à rien
      d'autre. Lance les tests. Termine par un résumé (fichiers, décisions,
      tests/résultats)."
```

### Héritage du provider et des credentials (vecteur 11)

- Le provider/modèle hérités sont ceux du modèle **vivant** de la session teacher :
  `session_start` initialise, puis **chaque `model_select`** (`/model`, Ctrl+P, `pi.setModel()`)
  met à jour. Un modèle changé en cours de session n'est jamais périmé côté builder.
- **Fail fast avant tout spawn** (niveaux 1/2) : si le provider de session est inconnu, ou si
  `ctx.modelRegistry.getProviderAuthStatus(provider).configured === false`, le builder n'est
  **pas** lancé (le défaut de l'agent dir — ex. mistral sans clé — ne doit jamais être utilisé)
  et l'étape redevient pending immédiatement avec l'erreur explicite.
- **Agent-dir jetable pour TOUT child** : le builder ne tourne jamais sur le vrai agent dir.
  Un dossier temporaire reprend l'agent dir par symlinks, **sauf** `settings.json` et
  `auth.json` :
  - `settings.json` (0600) = copie du vrai **sans les entrées `pi-compagnon`** → le gate ne
    peut jamais charger dans le child, pas de récursion (D26), alors que **toutes les autres
    extensions providers** restent chargées ;
  - `auth.json` (0600) = copie du vrai `auth.json` (les credentials `stored` — ex. `mistral`
    en OAuth — se résolvent dès que l'extension qui enregistre le provider est chargée), ou,
    pour une clé `environment`/`runtime` (l'env du terminal hc est celui du core hc, pas du
    teacher), l'entrée `{provider: {type:"api_key", key}}`. La clé n'apparaît jamais en argv
    ni dans un label.
- **`-na`, PAS `-ne`** : le child est une session pi normale (`--no-extensions` coupait aussi
  les packages providers — un provider enregistré par extension, comme
  `pi-mistral-subscription`, devenait inutilisable et le child mourait sur
  « No API key found for mistral »). `-na` (`--no-approve`) garde le run non interactif :
  aucun prompt de confiance projet ne peut le bloquer.
- **Watchdog de démarrage** : tant que le child n'a produit aucun tour, `hc wait` se fait par
  tranches de 30 s et le texte du terminal est inspecté. Une sortie fatale (`No API key found
  for`, `credentials_not_configured`, `provider_not_found`, `Use /login to log into a
  provider`) coupe le builder **dès le premier contrôle (quelques secondes)** ; un child qui
  ne démarre toujours pas après 90 s est coupé aussi (`BUILDER_STARTUP_MAX_WAIT_MS`) — un
  démarrage lent n'est jamais tué à 30 s pour autant. L'étape redevient pending avec la
  sortie du terminal en `stderr`. Le timeout global de 15 min reste le seul recours pour un
  child qui *tourne* mais n'aboutit pas.
- **Agent-dir impossible à préparer = fail fast** : le builder ne retombe JAMAIS sur le vrai
  agent dir (le gate y serait chargé). `sessions/` n'est pas partagé : les sessions du
  builder restent dans le dossier temporaire, jamais dans le picker du teacher.
- Provider + modèle hérités de la session du teacher (pas le défaut de l'agent dir). Lecture
  du résultat par l'extension : `hc wait` + `hc get --json` + `hc read --json` (API CLI JSON,
  jamais d'écran) — pas de `hc send`.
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
  "--mode", "json", "-p", "--no-session", "-na",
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

## Externe — orchestrateur déclaratif (`Builder: external <nom>` dans le profil projet)

Une ligne `Builder: external <nom>` (ex. `Builder: external t3code`) dans `.compagnon/profile.md` du projet déclare que les étapes approuvées sont implémentées par un **sous-agent orchestré par un outil externe** (T3 Code `delegate_task`, Paceo, …), pas par le builder interne :

- **Précédence** : `/compagnon builder …` (session) > ligne `Builder:` du profil projet > `config.json` global > `auto`.
- **Comportement** : `external` équivaut à `inline` côté extension → une approbation **grant** le budget d'écriture à l'agent principal (au lieu de `delegate` au builder interne hc/subagent, désactivé pour ce projet).
- **Injection** : au restore (`session_start`, re-injection après compaction), le message ajoute l'instruction « déléguer chaque étape approuvée à un sub-agent orchestré par `<nom>`, en passant le prompt builder embarqué VERBATIM » + le prompt `compagnon-builder` embarqué. Si aucun outil d'orchestration n'est dispo dans la session, le LLM doit le dire et implémenter inline.
- **Limite** : l'extension ne peut pas appeler l'orchestrateur elle-même — c'est déclaratif ; c'est le LLM principal qui passe le prompt au sub-agent via ses propres outils.
- Valeur invalide ou fichier illisible → ignorée (fail-open, config globale).

## Pendant le build

- **Gate armé côté agent principal** (si on) : plus de conflits de fichiers ; l'approbation est scopée à l'étape.
- Le **teacher** (le principal) prépare en parallèle : leçon, cartes, questions predict-first — l'apprentissage ne ralentit pas le build.
- Le rapport du builder est reformulé en **✦ Implementation report** (quoi/où/comment/pourquoi + tests réels) avant validation humaine — jamais le diff brut seul.

## Échecs

| Cas | Comportement |
|---|---|
| Builder échoue / exit ≠ 0 | Erreur préservée (stderr, **avec la sortie du terminal lue avant le kill**), l'étape redevient en attente, checkpoint re-présenté |
| hc kill de l'utilisateur | Idem : rien de validé, diff non présenté |
| Deux étapes successives | Un builder à la fois ; séquentiel ; jamais deux builders sur le même repo en // |
| Provider de session inconnu ou sans credentials (vecteur 11) | **Fail fast** : aucun spawn, ok:false immédiat avec provider+source — jamais de fallback sur le provider par défaut de l'agent dir (bug observé : builder sur mistral sans clé, hang de 15 min) |
| Timeout 15 min (niveau 1) | `hc read` avant `hc kill` : la sortie du terminal (ex. « No API key found ») est incluse dans le rapport d'échec |
