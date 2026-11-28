# p4b — rapport : `extensions/builder.ts` + `lb-builder.md` embarqué

Statut : **livré — 17/17 tests verts** (`node --test tests/builder.test.ts`), suite complète 161/161.
Fichiers touchés : `extensions/builder.ts` (nouveau), `tests/builder.test.ts` (nouveau). Rien d'autre.

## Livré

- Interface exacte de la tâche : `BuilderMode` ("auto"|"hc"|"subagent"|"inline"), `BuilderStep`,
  `BuilderResult`, `BuilderHandle` (`run` jamais throw → ok:false, `cleanup` idempotent,
  `activeLevel` résolu au run), `createBuilder(opts)`.
- **Niveau 1 — hc** : détection `spawnSync("hc", ["--version"])` (3 s) ; run
  `hc run --bg --name lb-builder-<N> [--label herdr.space=… --label herdr.tab=…] --cwd <repo> -- pi "<step>"`
  (labels affichage pur, jamais interprétés) ; attente `hc wait <name> --json --timeout <slice>` en boucle
  jusqu'au deadline global 15 min, statut lu via `hc get <name> --json` (state/exit_code/status) ;
  sortie lue via `hc read <name> --json --lines 1000` (JSON, pas de parsing d'écran ; `hc send` jamais utilisé
  par l'extension) ; `hc kill` + `hc rm` après chaque run ET dans `cleanup()`. Toute commande hc indisponible
  en cours de route → kill du terminal + fallback niveau 2.
- **Niveau 2 — subagent pi bundlé** : `getPiInvocation()` porté à l'identique de
  `examples/extensions/subagent/index.ts` (cas Bun `/$bunfs/root/…` et `B:/~BUN/root/…` couverts, testés) ;
  spawn `pi --mode json -p --no-session --append-system-prompt <tmp>/lb-builder.md --tools
  read,write,edit,bash,grep,find,codemode [--model <builderModel>] "Task: <step>"` dans `repo`,
  `shell:false` ; NDJSON parsé (message_end → dernier texte assistant) ; SIGTERM puis SIGKILL (5 s) sur
  abort/timeout ; `lb-builder.md` embarqué en const (`LB_BUILDER_PROMPT`), écrit en 0600 dans un mkdtemp.
- **Niveau 3 — inline** : `{ ok:true, level:3, summary:"inline: the main agent implements the step itself" }` ;
  utilisé si mode "inline", ou si aucun spawn possible ET mode auto (spawnFailed au run).
- **Sélection** : auto = hc si dispo sinon 2 (jamais d'échec sec) ; `hc` forcé mais absent → 2 ; subagent → 2.
- `changedFiles` via `git status --porcelain` (lecture seule) pour les niveaux 1-2.

## Auto-audit — 10 vecteurs (en header du module, testés quand pur)

1. hc absent (auto) → niveau 2 (`resolveBuilderLevel("auto", false) === 2`, testé) ;
2. mode hc forcé absent → 2 (testé) ;
3. binaire Bun compilé → `getPiInvocation` POSIX + Windows (testé) ;
4. timeout 15 min → kill + ok:false « step re-pending » (niveau 1 : kill+rm du terminal ; niveau 2 : timedOut → SIGTERM/SIGKILL) ;
5. abort/cleanup → SIGTERM puis SIGKILL après 5 s (`KILL_GRACE_MS`, timers unref) ;
6. injection `; rm -rf /` dans step.text → un seul élément argv derrière `--`, `spawn(..., shell:false)` (testé sur
   `buildHcRunArgs`/`buildSubagentArgs` avec step hostile) ; aucun eval ; stderr conservé pour diagnostic uniquement ;
7. double run → garde synchrone « a builder is already running » en ok:false (testé) ;
8. double `cleanup()` → no-op (testé) ;
9. stdout non-JSON → ignoré sans crash (`extractAssistantText`, testé) ;
10. step.text vide → ok:false avant tout spawn (testé).

## Écarts (documentés, assumés)

- `hc read --terminal <name>` (note de la tâche) → CLI réelle : `hc read <name> --json --lines N` (terminal en
  positionnel ; `--json` pour de la sortie structurée plutôt que du texte d'écran).
- `--` ajouté avant `pi` dans `hc run` pour qu'un step commençant par `-` ne soit jamais pris pour un flag.
- Le ok du niveau 1 vient de `hc get --json` (state `finished` + exit_code, ou status `done`), pas du code de
  `hc wait` (qui peut rendre sur `message`/check-in).
- `LbBuilder` (config.ts) n'a pas "inline" : conforme à la tâche, "inline" n'existe qu'en `BuilderMode` runtime.
- Niveau 3 pour auto-si-spawn-impossible décidé au run (spawnFailed), pas à la détection.

## Non fait (volontairement)

Aucun spawn réel exécuté (tâche : « tu écris le module, tu ne l'exécutes pas ») : les tests n'exercent que le
niveau inline (aucun process) + les fonctions pures. Le spawn hc/subagent sera testé par l'audit orchestrateur.
Aucun sous-agent démarré. Aucune modification hors `extensions/builder.ts` + `tests/builder.test.ts`.
