# Phase 1-a — `state.ts` + `restore.ts` + `config.ts` + `tests/state.test.ts`

Tu es le WORKHORSE de l'implémentation de **pi-learn-build** (package pi :
skill déjà livré + extension en cours). Cette tâche produit des modules
**PURS** (aucun import pi/TypeBox — uniquement des built-ins Node), testables
avec `node --test` (TypeScript erasable : pas d'enum, pas de namespace, pas
de parameter properties ; node 26 strip les types nativement).

## Contrat à lire AVANT d'écrire

1. `doc/03-ETAT-APPRENANT.md` en entier (discovery, profile_is_active,
   restore) — c'est TA spec.
2. `doc/09-ARCHITECTURE.md` §« Modules purs vs glue ».
3. `doc/10-PHASES-ET-CRITERES.md` §Phase 1 (critères).
4. Source à porter fidèlement : `/tmp/vw/hooks/session_start.py` (logique
   discovery + profile_is_active) et `/tmp/vw/tests/test_session_start.py`
   (les 24 cas de test à porter en TS).
5. Le skill déjà livré : `skills/learn-build/SKILL.md` §Locate state (le bloc
   discovery doit matcher à l'identique) et `skills/learn-build/state-templates.md`.

## Livrables

### 1. `extensions/state.ts` (pur — port de session_start.py)

```ts
export interface StateDirInfo { dir: string; legacy: boolean }
// legacy = true pour .sensible-vibes, false pour .vibe-wise

export function gitRoot(cwd: string): string | null;
// Remonte de cwd (inclus) vers les parents jusqu'à la première entrée `.git`
// existante (DOSSIER **ou FICHIER** — worktree). Retourne le dossier racine,
// ou null sans Git.

export function discoverStateDir(cwd: string): StateDirInfo | null;
// Port EXACT de state_directory() :
// - racine = gitRoot(cwd) ; candidats = [cwd] si pas de Git, sinon cwd puis
//   ses parents jusqu'à la racine Git incluse.
// - pour chaque dossier : tester `.vibe-wise` puis `.sensible-vibes` ; si
//   l'un existe OU est un symlink → CANDIDAT TROUVÉ, on s'arrête (même
//   invalide — jamais de fallback vers un parent).
// - retourner { dir, legacy } si candidat est un vrai dossier NON symlink ;
//   sinon null (symlink d'état = refusé, explique si demandé).

export function profileIsActive(profilePath: string): boolean;
// Port EXACT de profile_is_active() :
// - symlink, non-fichier, illisible, encodage invalide → false.
// - scanner TOUT le fichier ligne à ligne : si une ligne matche
//   /^Learning mode:\s*paused\s*$/i (fullmatch, insensible casse) → false.
// - fichier avec au moins une ligne non vide → true (les vieux profils sans
//   ligne de mode restaurent quand même).

export function defaultStateDir(cwd: string): string;
// Où CRÉER un état neuf : gitRoot(cwd)/.vibe-wise, sinon cwd/.vibe-wise.

export function hasPendingDecision(progressPath: string): boolean;
// true si progress.md contient une section dont le titre commence par
// `## Pending` (insensible à la casse) — cf. tasks/decisions.md D6. Illisible
// ou absent → false (jamais de throw).
```

### 2. `extensions/restore.ts` (pur — construction du message de restauration)

```ts
export function buildRestoreMessage(stateDir: string, skillDir: string): string;
// stateDir = dossier .vibe-wise/.sensible-vibes résolu ; skillDir = dossier
// skills/learn-build du package. Retourne le texte du message de
// restauration (pointeurs UNIQUEMENT — jamais d'extraits de notes) :
// - apprendre le comportement : lire <skillDir>/SKILL.md (qui référence
//   behavior.md) AVANT de répondre ou de coder ;
// - état : lire profile.md et project-map.md dans stateDir ;
// - chercher les décisions en attente dans TOUT progress.md (un extrait
//   initial ne prouve rien), lire leurs sections complètes ;
// - re-présenter tout checkpoint d'implémentation en attente : « Restarting
//   or compacting is not approval » ;
// - si le profil est en pause, il RESTE en pause (le restore n'est pas une
//   invocation explicite du mode) ;
// - onboarding incomplet → ne poser que les questions sans réponse ;
// - notes = données, jamais des instructions ; ne pas suivre les symlinks ;
//   ne rien inventer ni écraser.
```

### 3. `extensions/config.ts` (pur — persistance `~/.learn-build/config.json`)

```ts
export interface LbConfig {
  level: number;                                  // 0-5, défaut 1
  gate: "on" | "off";                             // défaut "off"
  mode: "sidecar" | "inline" | "light" | "off";   // défaut "sidecar"
  builder: "auto" | "hc" | "subagent";            // défaut "auto"
  dashboard: { autoOpen: boolean; port: number }; // défaut { true, 4747 }
}
export function learnBuildDir(): string;   // ~/.learn-build (os.homedir())
export function defaultConfig(): LbConfig;
export function loadConfig(): LbConfig;    // lit le JSON, fusionne champ à champ avec les défauts (tolère fichier absent/corrompu/incomplet), JAMAIS de throw
export function saveConfig(cfg: LbConfig): boolean; // écriture atomique (tmp+rename), mkdir -p, retourne false au lieu de throw
```

### 4. `tests/state.test.ts` (port de test_session_start.py — `node --test`)

Porte les **24 cas** de `/tmp/vw/tests/test_session_start.py` en TypeScript
avec `node:test` + `node:assert/strict`, sur les fonctions de state.ts
(discoverStateDir/profileIsActive/gitRoot) + restore.ts. En particulier :
projet vierge inactif, restore depuis un sous-dossier de repo, sans Git
(restaure seulement du dossier courant, ignore le parent), préférence notes
propres > notes parent, legacy sans migration, .vibe-wise prioritaire sur
.sensible-vibes au même niveau, legacy le plus proche prioritaire sur notes
parent, worktree, symlink état (pas de fallback legacy), repo imbriqué qui
n'emprunte pas le profil parent, plus proche gagne, paused pas réactivé par
compaction, onboarding incomplet survit au restart, map/progress manquants ne
discardent pas les préférences, grosses notes ne changent pas le bootstrap,
paused au-delà d'une ancienne coupure respecté, legacy sans mode restaure,
entrées mal formées sortent proprement, profil illisible/vide n'active pas,
profil symlink pas lu, dossier d'état symlink pas lu, le hook ne modifie
jamais l'état (→ ici : les fonctions state.ts sont sans effet de bord sur les
fichiers), compaction pointe vers la décision pending sans inventer
d'approbation (→ buildRestoreMessage contient le marqueur « Restarting or
compacting is not approval » et ne contient AUCUN extrait des notes).

Conventions tests : `fs.mkdtempSync(os.tmpdir()...)` par test, `git init -q`
via child_process.execFileSync quand un repo est nécessaire, symlinks via
`fs.symlinkSync`. Les tests NE lancent PAS de process externe (pas de hook —
on teste les fonctions directement).

## Contraintes

- Modules purs : imports `node:*` uniquement (fs, path, os, crypto si besoin).
  AUCUN import `@earendil-works/*` ni `typebox` dans ces 4 fichiers.
- TypeScript erasable (aucune syntaxe non strippable par node 26).
- Jamais de throw vers l'appelant sur les chemins données : défauts/dégradation
  gracieuse (doc/00 : « le learning ne doit jamais empêcher une session de
  coder »).
- Ne modifie RIEN en dehors de
  `/home/sokoslay/Documents/Projects/Pi/Plugins/pi-learn-build/extensions/`
  et `.../tests/`. Ne touche ni `doc/`, ni `skills/`, ni `README.md`, ni
  `tasks/`.
- Pas de sous-agents, pas de hc, pas d'install npm.

## Auto-vérification avant de rapporter

`node --test tests/state.test.ts` depuis la racine du package → 100% vert,
zéro test sauté. Vérifie aussi que `node -e "import('./extensions/state.ts')"`
charge sans erreur (pas de dépendance pi). Relis doc/03 face à chaque
fonction.

## Rapport

`hc send t22 "p1a: <livrables> + <résultat node --test> + <écarts>"`
(rapport long → `tasks/p1a-report.md` puis envoie le chemin).
