# Phase 1-c — `extensions/gate.ts` : le gate mécanique (polarité approbation)

Tu es l'agent SECURITY de l'implémentation de **pi-learn-build** (package
pi). Ce composant est sécurité-critique : il bloque les écritures de l'IA
tant qu'aucun checkpoint d'implémentation n'a été validé par l'humain, et il
doit résister aux tentatives de contournement (bash déguisée, chemins
trompeurs, injection). Écris-le comme si un adversaire allait l'attaquer
(c'est prévu : un audit adversarial suivra).

## Contrat à lire AVANT d'écrire

1. `doc/05-DIAL-ET-GATE.md` en entier — TA spec (surtout §« Le gate
   mécanique » : polarité, blocages, exemptions, budget, échappatoires,
   sortie du deny, bash déguisée, §« Ce que le gate n'est pas »,
   §« Interactions builder ↔ gate »).
2. `doc/02-CHECKPOINTS.md` §Pending decisions (« restarting is not
   approval »).
3. `doc/09-ARCHITECTURE.md` (events `tool_call`, modules purs vs glue).
4. `doc/08-PORTABILITE.md` §Règles de code (le gate marche en
   TUI/print/json/rpc — jamais de dialog dans le chemin de décision).
5. `tasks/decisions.md` D11 (mécanisme `grants: "implement"` de lb_question),
   D13 (config.ts existe déjà : `extensions/config.ts` — lis-le pour
   l'interface `LbConfig`/`loadConfig`/`saveConfig`).
6. Docs pi : `/home/sokoslay/.local/share/mise/installs/pi/1.7.0/pi/docs/extensions.md`
   — sections Tool Events (tool_call : `{ block: true, reason }`, input
   mutable, isToolCallEventType), Error Handling, ExtensionContext.
7. Exemples pi : `examples/extensions/permission-gate.ts`,
   `examples/extensions/protected-paths.ts` (patterns de blocage).

## Menace (modèle adversaire)

L'AGENT (le LLM) est l'adversaire : il peut essayer d'écrire sans approbation
en passant par `write`, `edit`, des outils d'édition alternatifs, ou `bash`
mutante déguisée (redirections, tee, backticks, chaînes de commandes avec
`;`, `&&`, `||`, `|`, sous-shell `$(...)`, heredoc vers fichier, `xargs`,
`find -exec`, `git commit/push/checkout`, npm install…). Les chemins
d'exemption ne doivent PAS être contournables par `..`, chemins relatifs,
ou symlinks pointant hors zone. Le gate ne doit JAMAIS pouvoir être
contourné par un input malformé — et ne doit JAMAIS crasher une session
(fail-open uniquement sur erreur interne, jamais sur décision explicite).

## Spec fonctionnelle (doc/05)

- **Polarité approbation** : quand le gate est ON et qu'aucune approbation
  active → tout tool d'écriture/mutation est bloqué. Approbation active =
  l'utilisateur a répondu à un `lb_question` avec `grants: "implement"`
  (l'entry index.ts appellera `gate.approveStep()` sur le tool_result de
  lb_question — ton module expose le moyen, pas le branchement).
- **Bloqué** : `edit`, `write`, `replace`, `replace_match`, `insert`,
  `copy`, `move`, `powershell`, et `bash` mutante (patterns détectés AVANT
  exécution), et tout tool inconnu déclaré écrivant ? NON — fail-open pour
  les tools inconnus (doc/05 : deny uniquement sur décision explicite et
  sûre), MAIS `bash`/`powershell` sont toujours analysés.
- **Passe toujours** : `read`, `grep`, `find`, `ls`, `ffgrep`, `fffind`,
  `todo`, `codemode`, `web_search`… (lecture seule), bash lecture seule
  (`git status|diff|log`, tests, `cat`, `ls`, `node --test`…), et tout tool
  hors de l'ensemble d'écriture connu.
- **Exemptions de chemins** (toujours, même sans approbation) : `.vibe-wise/**`,
  `~/.learn-build/**`, fichiers du package pi-learn-build lui-même. NB :
  la mutation de `.gitignore` n'est PAS exemptée ; `git commit` n'est pas
  exempté.
- **Budget** : une approbation = **10 mutations** max (constante exportée
  `MUTATION_BUDGET = 10`) ; chaque mutation autorisée (non exemptée) décrémente ;
  à 0 → re-bloqué, checkpoint suivant requis. Les mutations du BUILDER
  (lancées hors process de l'agent principal, phase 4) ne passent pas par ce
  gate — pas de budget partagé à prévoir ici.
- **Approbation perdue** : pas de persistance de l'approbation — restart /
  nouvelle session → plus d'approbation (état en mémoire uniquement ; le
  state du gate n'est JAMAIS écrit sur disque).
- **`ship`** : `gate.ship(minutes, reason)` désarme le gate N minutes (défaut
  10 si 0/absent), raison enregistrée dans le state en mémoire (jamais
  questionnée), re-armement automatique à l'expiration.
- **Sortie du deny** : `{ block: true, reason }` où reason = message
  pédagogique CITANT TOUJOURS les échappatoires, modèle :
  « Implementation checkpoint required before writing — describe the step
  and propose it (lb_question with grants: "implement"), or use
  /learnbuild ship <min> <reason> for an urgent fix, or /learnbuild gate
  off. » (adapter au tool bloqué ; mentionner ce qui a été détecté, ex. la
  commande bash incriminée tronquée).
- **Ce que le gate n'est pas** : ne bloque pas le texte ; ne remplace pas
  les permissions pi ; fail-open sur erreur INTERNE du gate (try/catch
  global — une exception du gate ne doit jamais bloquer ni casser la
  session), mais deny ferme sur détection explicite.
- **Défaut** : OFF (`config.gate === "off"` par défaut, lu via config.ts).

## Livrable : `extensions/gate.ts`

Deux couches dans UN fichier :

### 1. Cœur PUR (aucun import pi — testable node --test)

```ts
export const MUTATION_BUDGET = 10;
export interface GateState { enabled: boolean; budget: number;
  shipUntil: number | null; shipReason?: string }
export function createGateState(enabled: boolean): GateState;
export function isBashMutating(command: string): boolean;   // patterns AVANT exécution
export function isPathExempt(path: string, cwd: string, pkgDir: string): boolean;
// true pour .vibe-wise/**, ~/.learn-build/**, <pkgDir>/** — résout les
// chemins absolus, normalise (path.resolve), refuse le contournement par
// '..' (resolve suffit), et NE suit PAS les symlinks (stat+lstat : si le
// chemin ou un parent résolu est un symlink hors zone → non exempté).
export function decide(state: GateState, toolName: string,
  input: { path?: string; command?: string; [k: string]: unknown },
  ctx: { cwd: string; pkgDir: string; now: number }): GateDecision;
// GateDecision = { block: true; reason: string } | { block: false }
// - disabled / ship actif → allow (sans consommer de budget)
// - tool écriture : chemin exempt → allow (sans budget) ; sinon pas
//   d'approbation (budget ≤ 0) → deny ; approbation → allow + budget-1
//   (la décrémentation se fait via consumeApproval(state) ou dans decide —
//   choisis et documente)
// - bash : commande non mutante → allow ; mutante → même logique
//   approbation/exemption (un bash mutant n'a pas de chemin exempt SAUF si
//   TOUTES les cibles de redirection détectées sont exemptes — best effort,
//   faux positifs assumés)
export function approveStep(state: GateState): void;   // budget = MUTATION_BUDGET
export function ship(state: GateState, minutes: number, reason: string, now: number): void;
export function setEnabled(state: GateState, enabled: boolean): void;
```

### 2. Glue pi (dans le même fichier, importée uniquement par index.ts)

```ts
export interface GateHandle { state: GateState; approveStep(): void;
  ship(minutes: number, reason: string): void; setEnabled(b: boolean): void;
  persist(): void /* re-sauvegarde config.gate via saveConfig */ }
export function registerGate(pi: ExtensionAPI, handle: GateHandle): void;
// pi.on("tool_call") : garde fail-open GLOBAL (try/catch → undefined),
//   isToolCallEventType pour bash/write/edit/…, appelle decide(), retourne
//   { block: true, reason } ou undefined. MAIS un deny n'est émis QUE sur
//   décision explicite ; toute erreur interne → allow + log discret.
```

`isBashMutating` : détecte AVANT exécution au minimum : redirections `>` `>>`
`<>`, `tee`, `sed -i`, `rm`, `rmdir`, `mv`, `cp`, `mkdir`, `touch`,
`chmod`/`chown`/`chgrp`, `ln`, `truncate`, `shred`, `dd`, `git
commit|push|merge|rebase|checkout|reset|restore|stash|clean|apply|am|rm|mv`,
`npm|pnpm|yarn|bun` `install|i|add|remove|uninstall|update`, `pip install`,
`cargo install|build`, `make`, `curl|wget` (écrivent des fichiers ?), 
`> f` via backticks/`$(...)`, heredoc `<<`/`<<-` collant vers un fichier,
`xargs` … -exec, `find -exec|-delete`, `python -c` écrivant, `node -e`
écrivant ? — RÈGLE : détecte les CONSTRUCTS mutants génériques
(redirection, tee, sed -i, git sous-commandes mutantes, gestionnaires de
paquets) plutôt que d'essayer d'énumérer tous les programmes ; faux
positifs assumés (prix du verrou, doc/05). Une commande qui NE matche
aucun pattern mutant et contient `cat`/`ls`/`grep`/`git status` etc. →
non mutante. Les commandes composées (`;`, `&&`, `||`, `|`, newline)
sont analysées SEGMENT PAR SEGMENT (chaque segment doit être non mutant).
Les quotes et l'échappement ne doivent pas casser la détection
(`echo "x" > f`, `echo x \> f`?, backticks) — raisonne en tokens bash
simple, documente les limites honnêtement dans les commentaires.

## Contraintes

- Imports : `node:*` pour le cœur ; `@earendil-works/pi-coding-agent` pour la
  glue (dans le même fichier, la glue importe le cœur local). TypeScript
  erasable.
- **AUCUNE** écriture disque du state du gate (approbation perdue au restart
  = invariant).
- Le deny reason ne fuit jamais de secrets (pas d'output de commande brut
  long — tronque à ~200 chars).
- Zéro dialog, zéro UI dans le chemin de décision (print/json/rpc/TUI :
  même comportement).
- Ne modifie RIEN en dehors de
  `/home/sokoslay/Documents/Projects/Pi/Plugins/pi-learn-build/extensions/gate.ts`.
  Ne crée pas index.ts ni de tests (les tests viennent en phase 2) ; ne
  touche ni doc/, ni skills/, ni tasks/ (tu peux LIRE tasks/decisions.md).
- Pas de sous-agents, pas de hc.

## Auto-vérification

Déroule mentalement chaque ligne de doc/05 §gate face à ton code. Puis
attaque ton propre code : liste 10 vecteurs de contournement (ex. `bash -c`,
sous-shells, `cp` vers zone exemptée, `git -C`, PATH relatif, symlink,
chemin avec `..`, npm scripts, `xargs rm`, redirection dans un heredoc) et
vérifie la réponse de decide() pour chacun — documente ce tableau dans les
commentaires du fichier. Un audit adversarial indépendant suivra ta
livraison.

## Rapport

`hc send t22 "p1c: gate.ts livré + <tableau vecteurs×réponse résumé> + <écarts>"`
(rapport long → `tasks/p1c-report.md` puis envoie le chemin).
