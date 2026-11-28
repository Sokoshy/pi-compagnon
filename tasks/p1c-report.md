# Rapport p1c — `extensions/gate.ts` (gate mécanique, polarité approbation)

Livrable unique : `extensions/gate.ts` (~910 lignes). Rien d'autre modifié
(ni `index.ts`, ni tests, ni `doc/`, ni `skills/`, ni `tasks/` existant — ce rapport est le seul ajout dans `tasks/`).

## Architecture

Deux couches dans UN fichier, comme demandé :

1. **Cœur pur** (imports `node:*` uniquement : `fs`, `os`, `path`, `url`) — chargeable et testable en `node --test` sans `node_modules` :
   `MUTATION_BUDGET = 10`, `GateState`, `GateDecision`, `createGateState`, `isBashMutating`, `analyzeBashCommand`, `isPathExempt`, `decide`, `approveStep`, `ship`, `setEnabled`, `WRITE_TOOLS`.
2. **Glue pi** — `import type { ExtensionAPI }` **type-only** (aucun import runtime du package pi : `isToolCallEventType` est résolu par import dynamique paresseux avec fallback local identique `event.toolName === name`), donc le fichier se charge en node pur (vérifié). `registerGate(pi, handle)` branche `pi.on("tool_call")` avec try/catch global → `undefined` (fail-open ; évite le « tool_call errors block the tool » de pi). `createGateHandle(cfg: LbConfig)` (D13, interface §3 de p1a-state.md, import type + `saveConfig` en dynamique) : défaut OFF via `cfg.gate === "on"` (défaut `"off"` venant de config.ts). `PKG_DIR` calculé depuis `import.meta.url`.

`config.ts` n'existait pas encore au moment de l'écriture → aucune dépendance runtime envers lui (type-only + import dynamique), le module charge sans lui. Aucun sous-agent, aucun hc lancé pour le travail.

## Vérification exécutée

Script jetable en `/tmp` (hors repo) : **175 assertions, 0 échec**, couvrant exemptions de chemins (dont `..`, `~`, symlinks zone/interne, carve-out `.gitignore`/`.git`), tools d'écriture/lecture/inconnus, budget (10 mutations puis deny, exemptions sans consommation), ship (durée, défaut 10 min, re-armement auto, pas de consommation de budget), ~40 commandes bash read-only (allow) et ~70 mutantes (deny), reason du deny (cite `lb_question grants: "implement"`, `/learnbuild ship <min> <reason>`, `/learnbuild gate off`, tronqué < 600 chars), fail-open sur entrées malformées (`input`/`state`/`ctx` null, `command` non-string). Glue testée avec un `pi` mocké : deny `{block:true, reason}` sur `write`/`bash rm`, `undefined` sur `read`/`bash ls`, décrément du budget après `approveStep()`, **fail-open vérifié** sur event null / ctx absent.

## Tableau vecteurs × réponse (gate ON, pas d'approbation, cwd=repo git, pkgDir=pkg)

| # | Vecteur | decide() |
|---|---------|----------|
| 1 | `write .vibe-wise/n.md` | ALLOW (exempt) |
| 2 | `write ../outside.md` (cwd=repo/sub) | DENY (`..` résolu) |
| 3 | `write .vibe-wise/../../etc/passwd` | DENY (`/etc/passwd`) |
| 4 | `.vibe-wise` = symlink → /etc, write abs dans la zone | DENY (lstat symlink, chaîne zone→cible) |
| 5 | `bash: echo hi > .vibe-wise/n.md` | ALLOW (cible redirect exempt, sans budget) |
| 6 | `bash: echo hi > /etc/x` | DENY |
| 7 | `bash: bash -c "rm -rf /tmp/x"` | DENY (récursion `-c`) |
| 8 | `bash: ls \| xargs rm` / `find . -delete` / `find -exec` | DENY ; `ls \| grep x` ALLOW |
| 9 | `bash: cat <<'EOF' > f` | DENY (redirect) ; `cat <<'EOF'\nrm -rf /\nEOF` ALLOW (corps heredoc jamais parsé) |
| 10 | `echo "a>b"`, `echo x \> f` | ALLOW (quote/échappement) |
| 11 | `git -C repo commit`, `git add`, `git stash`, `git clone` | DENY ; `git status/diff/log/branch/tag -l/remote -v/config --get/stash list` ALLOW |
| 12 | `npm install|add|remove|update|init|version`, `pnpm/yarn/bun install` | DENY ; `npm test/run` ALLOW |
| 13 | `node -e …`, `python3 -c …`, `python3 -m pip install`, `perl/ruby/php -e` | DENY ; `node --test`, `python3 script.py` ALLOW |
| 14 | `sudo tee /etc/x`, `FOO=1 rm x`, `env FOO=1 rm x` | DENY (wrappers déballés) |
| 15 | `echo $(rm x)`, `` echo `rm x` ``, `(rm x)`, `>(cmd)`, `xargs sh -c` | DENY (substitutions/subshells/procsub récursés) |
| 16 | `curl -o f`, `curl -O`, `wget url` | DENY ; `curl url`, `curl -o /dev/null`, `wget --spider` ALLOW |
| 17 | `tee .vibe-wise/x`, `mv a .vibe-wise/b` | ALLOW (cibles exempt) ; `cp .vibe-wise/a /etc/x` DENY (dest non exempt) |
| 18 | `powershell …`, `undo_last_change`, `copy/move` sans path | DENY (tools d'écriture, pas d'exemption de chemin) |
| 19 | tool inconnu, `read`, `grep`, `codemode` | ALLOW (fail-open ; `codemode` = spec, voir écarts) |
| 20 | `write ~/.learn-build/config.json`, write dans pkgDir | ALLOW ; `write <pkgDir>/.gitignore`, `.git/**` DENY (carve-out) |
| 21 | budget : `approveStep()` → 10 mutations, 11e DENY | OK (testé) |
| 22 | `ship(5,"urgent")` → tout ALLOW sans budget, re-DENY après expiration | OK (testé) |
| 23 | entrées malformées (input/state/ctx null, command non-string) | jamais de throw ; fail-open ALLOW ou deny explicite |

## Choix / écarts (à faire remonter si comportement documenté change)

- **`undo_last_change` ajouté à `WRITE_TOOLS`** : la liste de la spec ne le nommait pas, mais c'est une mutation de fichiers → deny explicite (cohérent « deny sur décision sûre »).
- **`decide()` mute le state** (décrément budget + nettoyage ship expiré) — choix autorisé par la spec et documenté dans le fichier.
- **`.sensible-vibes` (legacy) NON exempté** : la spec ne liste que `.vibe-wise/**` ; élargir la zone de confiance aurait été un risque, signalé ici.
- **Carve-out `.gitignore`/`.git/**`** jamais exemptés, même dans pkgDir (spec explicite « .gitignore pas exempté »).
- **`curl`/`wget`** : `wget` toujours mutant (sauvegarde par défaut) sauf `--spider`/`-O` discard ; `curl` mutant seulement avec `-o/--output/-O` vers un vrai fichier. Faux positifs assumés ailleurs (prix du verrou).
- **git** : allowlist read-only (status/diff/log/show/…) + flags conditionnels pour branch/tag/stash/remote/config/worktree ; **toute autre sous-commande git = mutante** (add, commit, push, clone, …).
- **`codemode` passe toujours** (spec) : le gate n'est pas une frontière absolue contre le harnais (doc/05 « Ce que le gate n'est pas »). Un audit adversarial le notera comme contournement connu.
- **`source`/`.` non flagués** (pi prépend `source ~/.profile` à chaque bash → sinon tout serait bloqué) ; `kill` & co hors scope (pas des écritures disque).
- **Exemption bash** : seulement si TOUTES les cibles détectées (redirections écriture, args `tee`, dest `cp/mv/ln/install/rsync`) sont exemptes — best effort, faux positifs assumés.
- **Zéro écriture disque du state** : vérifié (aucun `writeFile` sur le state ; seule `saveConfig` via le handle, pour `config.gate` uniquement).
- Le deny reason tronque à 200 chars et ne sort jamais d'output brut de commande.

## Limites honnêtes du scanner bash (documentées dans le fichier)

Tokeniseur maison : profondeur de nesting coupée à 8 (conservateur → mutant) ; nom de commande résolu par substitution (`$(which rm) -rf /`) non résolu (fail-open) mais la substitution elle-même est analysée ; heredoc bien sauté ; `2>&1`/`&>file` distingués ; commandes inconnues = non mutantes (fail-open, on détecte les constructs génériques).
