# Phase 4-b — `builder.ts` + `lb-builder.md` (adaptateur 3 niveaux, sécurité spawn)

Tu es l'agent SECURITY de **pi-learn-build**. Tu livres l'adaptateur builder
(doc/07) : une étape approuvée est implémentée par un exécutant externe
pendant que l'agent principal (teacher) prépare la pédagogie. C'est le
composant le plus délicat du package : spawn de processus, injection de
texte, cleanup. Aucune dépendance à herdr-app : hc est un adaptateur
OPTIONNEL avec fallback.

## Contrat à lire AVANT d'écrire

1. `doc/07-BUILDER.md` EN ENTIER (TA spec : sélection auto/hc/subagent,
   niveaux 1-3, échecs, cleanup, jamais deux builders sur le même repo).
2. `doc/08-PORTABILITE.md` (hc jamais requis ; sandbox extrême → inline).
3. `doc/09-ARCHITECTURE.md` ligne builder.ts + lb-builder.md.
4. `doc/05-DIAL-ET-GATE.md` §gate : l'approbation est scopée à l'étape.
5. Pi : `/home/sokoslay/.local/share/mise/installs/pi/1.7.0/pi/examples/
   extensions/subagent/index.ts` — **porte `getPiInvocation()` à l'identique**
   (cas binaire compilé Bun : argv[1] `$bunfs/root/...` ou `B:/~BUN/root/`),
   le pattern NDJSON `--mode json`, SIGTERM puis SIGKILL (5 s) sur abort.
   Docs pi `docs/extensions.md` §Long-lived resources (spawn + unref +
   cleanup) si utile.
6. `extensions/config.ts` (LbConfig.builder: "auto"|"hc"|"subagent" —
   vérifie les valeurs réelles), `extensions/deck.ts` (rien à toucher).

## Interface à livrer

```ts
// extensions/builder.ts
export type BuilderMode = "auto" | "hc" | "subagent" | "inline";
export interface BuilderStep {          // l'étape approuvée (texte du checkpoint)
  text: string;                          // "Implémente UNIQUEMENT cette étape : …"
  repo: string;                          // cwd du projet
}
export interface BuilderResult {
  ok: boolean;
  level: 1 | 2 | 3;                       // celui réellement utilisé
  summary: string;                        // résumé du builder (fichiers, décisions, tests)
  stderr?: string;                        // erreur préservée si échec
  changedFiles: string[];                 // pour le git diff côté principal
  terminal?: string;                      // nom du terminal hc (cleanup)
}
export interface BuilderHandle {
  run(step: BuilderStep): Promise<BuilderResult>;   // JAMAIS throw — ok:false
  cleanup(): void;                                 // kill + rm du builder hc, idempotent
  activeLevel(): 1 | 2 | 3;                        // résolu au run (auto → détection)
}
export function createBuilder(opts: {
  mode: () => BuilderMode;              // config.builder
  space?: () => string | undefined;     // labels herdr OPTIONNELS (affichage)
  tab?: () => string | undefined;
  sessionIndex: () => number;           // pour lb-builder-<N> incrémenté
  builderModel?: () => string | undefined;  // hérité par défaut
}): BuilderHandle;
```

## Niveau 1 — hc (si le binaire `hc` est joignable)

- Détection : `spawnSync("hc", ["--version"])` (timeout court) — échec →
  niveau 2 (mode auto) ; mode `hc` explicite mais indisponible → niveau 2
  aussi (doc/07 : auto = hc si dispo, sinon subagent ; jamais d'échec sec).
- `hc run --bg --name lb-builder-<N> --cwd <repo> [--label herdr.space=…
  --label herdr.tab=…] pi "…"` PUIS lecture du résultat (`hc wait <name>` +
  `hc read` équivalents via CLI, jamais de parsing d'écran ; `hc send` n'est
  pas utilisé par l'extension — le builder rend son résumé dans son terminal
  et l'extension le lit via la sortie du process spawné, pas via herdr).
  Précision d'implémentation : si la lecture du résultat hc n'est pas
  faisable proprement en CLI (pas d'API de sortie), utilise le niveau 2
  pour l'exécution et ne garde hc QUE comme terminal d'affichage — non :
  reste simple : niveau 1 = spawn `hc run --bg … pi "<step>"` + `hc wait` +
  `hc read --terminal <name>` (toute commande hc indisponible → fallback 2).
- Cleanup : `hc kill <name>` + `hc rm <name>` après lecture, dans `cleanup()`
  ET après chaque run (doc/07 §Cleanup). Timeout global (défaut 15 min) →
  kill + ok:false « step re-pending ».
- Les labels herdr ne sont JAMAIS interprétés (affichage pur, doc/07).

## Niveau 2 — subagent pi bundlé

- `getPiInvocation()` porté EXACTEMENT de l'exemple (binaire Bun inclus).
- Spawn : `pi --mode json -p --no-session --append-system-prompt <tmp>/lb-builder.md
  --tools read,write,edit,bash,grep,find,codemode [--model <builderModel>]
  "Task: <step>"` dans `repo` ; parse NDJSON (message_end) → résumé =
  dernier message assistant ; usage cumulé ; SIGTERM→SIGKILL sur abort/timeout.
- `lb-builder.md` écrit dans un tmpdir au premier usage (mode 0600) —
  CONTENU EMBARQUÉ dans builder.ts (const), pas un fichier du package à
  charger au runtime : « Tu es le builder de pi-learn-build. Implémente
  l'étape fournie, dans le repo fourni, UNIQUEMENT cette étape. Lance les
  tests si possible. Termine par : fichiers modifiés, décisions prises,
  tests + résultats. N'engage aucune conversation pédagogique. » (doc/07).
- Timeout global 15 min (config hard-coded ok), kill propre.

## Niveau 3 — inline

`run()` retourne `{ ok: true, level: 3, summary: "inline: the main agent
implements the step itself", changedFiles: [] }` — l'agent principal écrit
(déjà le comportement dial 1). Utilisé si spawn impossible ET mode auto,
ou mode "inline".

## Sécurité (audit intégré — un audit indépendant suivra)

- L'étape (`step.text`) est passée en ARGUMENT de process, jamais via
  shell : `spawn(cmd, args)` SANS shell:true ; aucun `eval` ; aucun
  parsing de stderr comme donnée de contrôle (seule conservation pour
  diagnostic).
- Toute erreur de spawn/détection → fallback puis ok:false ; le module ne
  throw jamais ; jamais deux builders simultanés (une promesse à la fois —
  rejet propre « a builder is already running » dans ok:false).
- Les chemins : repo = cwd du projet (fourni par la glue), tmpdir
  mkdtemp, cleanup idempotent.
- Écris dans le header un auto-audit : 10 vecteurs (hc absent → niveau 2 ;
  mode hc forcé absent → 2 ; bun compiled binary ; timeout → kill +
  ok:false ; abort → SIGTERM+SIGKILL ; injection shell `; rm -rf` dans
  step.text → argument littéral, non exécuté ; double run → ok:false ;
  cleanup double → no-op ; stdout non-JSON → ignoré sans crash ;
  step.text vide → ok:false).

## Contraintes

- TypeScript erasable ; builder.ts peut importer node built-ins
  uniquement (spawn/spawnSync, fs, os, path) — AUCUN import pi.
- Ne modifie RIEN en dehors de `extensions/builder.ts` (lb-builder.md est
  embarqué en const). Pas de tests exigés (spawn testé par l'audit
  orchestrateur), mais toute fonction pure intermédiaire peut être
  testée — si tu écris un test, mets-le dans `tests/builder.test.ts`.
- Pas de sous-agents, pas de hc POUR TRAVAILLER (ironique mais non) — tu
  écris le module, tu ne l'exécutes pas.

## Rapport

`hc send t22 "p4b: builder.ts + lb-builder.md livrés + auto-audit <n> vecteurs + écarts"`
(rapport long → `tasks/p4b-report.md`).
