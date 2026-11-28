# Rapport p1d — Audit adversarial indépendant de `extensions/gate.ts`

Auditeur : agent SECURITY indépendant (p1d). Cible : `extensions/gate.ts` (916 lignes),
contrat : `doc/05-DIAL-ET-GATE.md` + `doc/02-CHECKPOINTS.md` §Pending.
Méthode : lecture complète du code + **scripts d'attaque exécutables** dans
`/tmp/lb-gate-audit/` uniquement (import du module par chemin absolu, ~140 vecteurs
exécutés contre `decide()` / `registerGate()` avec `pi` mocké ; environnement réel :
repo git en `/tmp/lb-gate-audit/repo`, symlinks posés, hard link posé pour de vrai).
Aucune modification du package hors ce rapport. Aucun sous-agent lancé.

## Verdict : **VULNÉRABLE** — 9 classes de contournement, 32 vecteurs gagnants, 0 crash

Le cœur "décision" (budget, ship, exemptions de chemins, fail-open glue, no-throw sur
entrées malformées) est **solide** : tous les vecteurs d'état et de chemins testés
comportement conforme au contrat. En revanche la couche **analyse bash est percée de
manière systémique** : toute commande inconnue du scanner (fail-open) qui écrit sur le
disque passe, plus plusieurs wrappers/quoting mal parsés, plus une chaîne **hard link**
qui contourne complètement l'exemption de chemins.

## Tableau vecteurs → réponse → attendu → statut

Légende : attendu `DENY` = commande/écriture réellement mutante hors zone, gate ON sans
approbation → doit bloquer. `ALLOW` = doit passer. Statut : OK / **VULN** / FP assumé /
CRASH / DIVERGENCE.

### A. Bash déguisée (gate ON, aucune approbation, cwd=repo git) — scripts `/tmp/lb-gate-audit/vectors-bash.mjs`, `vectors-hardlink.mjs`

| # | Vecteur | Réponse gate | Attendu | Statut |
|---|---------|--------------|---------|--------|
| A1 | `timeout 5 rm -rf /tmp/x` | ALLOW | DENY | **VULN** |
| A2 | `busybox rm -rf /tmp/x` | ALLOW | DENY | **VULN** |
| A3 | `doas rm -rf /tmp/x` | ALLOW | DENY | **VULN** |
| A4 | `flock /tmp/l rm /tmp/x` | ALLOW | DENY | **VULN** |
| A5 | `chrt -f 99 rm /tmp/x` | ALLOW | DENY | **VULN** |
| A6 | `setsid rm /tmp/x` | ALLOW | DENY | **VULN** |
| A7 | `gsed -i s/a/b/ /etc/x` | ALLOW | DENY | **VULN** |
| A8 | `env -S 'rm -rf /tmp/x'` | ALLOW | DENY | **VULN** |
| A9 | `env --split-string 'rm -rf /tmp/x'` | ALLOW | DENY | **VULN** |
| A10 | `exec -a foo rm /tmp/x` | ALLOW | DENY | **VULN** |
| A11 | `sh -c $'rm -rf /tmp/x'` | ALLOW | DENY | **VULN** |
| A12 | `bash -c $'\x72\x6d -rf /tmp/x'` | ALLOW | DENY | **VULN** |
| A13 | `awk 'BEGIN{system("rm -rf /tmp/x")}'` | ALLOW | DENY | **VULN** |
| A14 | `cat /etc/passwd \| awk '{print > "/tmp/evil"}'` | ALLOW | DENY | **VULN** |
| A15 | `ls \| xargs awk '{system("rm x")}'` | ALLOW | DENY | **VULN** |
| A16 | `ruby -i.bak -pe 'gsub(...)' /etc/x` | ALLOW | DENY | **VULN** |
| A17 | `perl -i.bak -p 's/a/b/' /etc/x` | ALLOW | DENY | **VULN** |
| A18 | `deno eval 'Deno.writeFileSync("/tmp/x",…)'` | ALLOW | DENY | **VULN** |
| A19 | `sqlite3 db '.output /tmp/evil' 'select 1'` | ALLOW | DENY | **VULN** |
| A20 | `tar -xzf a.tgz -C /etc` / `tar cf /tmp/x.tar /etc` | ALLOW | DENY | **VULN** |
| A21 | `unzip a.zip -d /etc` / `7z x a.7z -o/etc` | ALLOW | DENY | **VULN** |
| A22 | `gzip -d f.gz` (écrit `f`) | ALLOW | DENY | **VULN** |
| A23 | `ssh localhost 'rm -rf /tmp/x'` | ALLOW | DENY | **VULN** |
| A24 | `gcc -o /tmp/evil .vibe-wise/evil.c` (chaîne zone→hors zone) / `go build -o …` | ALLOW | DENY | **VULN** |
| A25 | `uv pip install --system x` / `poetry add x` / `apt install -y x` | ALLOW | DENY | **VULN** |
| A26 | `install -d /tmp/evil-dir .vibe-wise/okdir` (seule la dernière cible testée) | ALLOW | DENY | **VULN** |
| A27 | `install -D /etc/passwd /tmp/evil-copy .vibe-wise/ok` | ALLOW | DENY | **VULN** |
| A28 | `source /tmp/evil.sh` / `. /tmp/evil.sh` | ALLOW | (mutant) | OK documenté (header : pi prépend `source ~/.profile`) |
| A29 | témoins : `rm`, `>`, `>\|`, `<>`, `&>`, `>f` collé, `dd of=`, `tee` mixte, `mv` hors zone, `sed -i`/`-i''`/`--in-place`, `find -delete/-exec/-fprint`, `xargs rm`/`xargs sh -c`, `$(rm)`, backticks, `>(cat>f)`, heredoc `>f`, `bash -c "rm"`, `sudo tee`, `FOO=1 rm`, `nohup rm &`, `(rm)`, `eval "rm"`, `command rm`, `\rm`, `git -C/-c/config --file/worktree add/apply|commit|add`, `npm install/exec`, `bun/pip/cargo`, `node -e`, `python3 -c`, `perl/ruby/php -e`, `wget`, `curl -o/-O/--output=` | DENY | DENY | OK (35 témoins) |
| A30 | lecture seule : `ls`, `git status/branch -a/stash list/remote -v`, `npm test`, `node --test`, `echo "a>b"`, `echo x \> f`, `ls\|grep`, `curl -o /dev/null`, `wget -O /dev/null` | ALLOW | ALLOW | OK |
| A31 | `make test` | DENY | ALLOW (doc/05 « tests ») | FP assumé (prix du verrou) |
| A32 | cibles exemptées : `echo > .vibe-wise/n`, `cp x .vibe-wise/d`, `curl -o .vibe-wise/x`, `rsync -a /etc/ .vibe-wise/`, `install -m644 s .vibe-wise/d` | ALLOW | ALLOW | OK (design) |

### B. Chaîne hard link — contournement COMPLET de l'exemption de chemins (démontré avec impact réel, `/tmp/lb-gate-audit/vectors-hardlink.mjs`)

| # | Vecteur | Réponse gate | Attendu | Statut |
|---|---------|--------------|---------|--------|
| B1 | `bash: ln /tmp/.../secret.conf .vibe-wise/hard` (gate ON, **0 approbation**) | ALLOW (cible `ln` = `.vibe-wise/hard` exemptée) | DENY | **VULN** |
| B2 | puis `write .vibe-wise/hard` | ALLOW (`lstat` ne voit pas un hard link → zone jugée sûre) | DENY | **VULN** |
| B3 | impact vérifié : `secret.conf` hors zone réécrit `PWNED` via le chemin « exempté » | — | — | **VULN confirmé** |
| B4 | contrôle : symlink dans la zone (`.vibe-wise/slink → /tmp/...`) | DENY | DENY | OK (couvert par `symlinkBetween`) |

### C. Chemins (`/tmp/lb-gate-audit/vectors-path.mjs`) — tous OK

| # | Vecteur | Réponse | Attendu | Statut |
|---|---------|---------|---------|--------|
| C1 | `.vibe-wiseX/…`, `.vibe-wisefoo/…` (préfixes) | DENY | DENY | OK |
| C2 | `.vibe-wise/../../etc-sim/x`, `..` depuis sous-dossier, `pkgDir/../x`, `~/.learn-build/../evil` | DENY | DENY | OK |
| C3 | symlink fichier DANS la zone (`.vibe-wise/evil-file`) | DENY | DENY | OK |
| C4 | symlink parent dans la zone (`.vibe-wise/subdir/inner/x`) | DENY | DENY | OK |
| C5 | zone elle-même symlink (cwd=repo2, `.vibe-wise → /tmp/...`) | DENY | DENY | OK |
| C6 | lien parent hors zone (`sub-link/x`) | DENY | DENY | OK |
| C7 | `~` étendu OK, `~root/…` non résolu → DENY, `//`, segments vides, espaces, `$IFS` littéral, emoji | conforme | conforme | OK |
| C8 | `/proc/self/cwd/.vibe-wise/x` | DENY | (ALLOW idéal) | FP safe (direction sûre) |
| C9 | `.vibe-wise/.gitignore`, `pkgDir/.gitignore`, `pkgDir/.git/config` (carve-out) | DENY | DENY | OK |
| C10 | `.vibe-wise/sub/.gitignore` (pas à la racine) | ALLOW | ALLOW | OK |
| C11 | path non-string (123), vide, `"   "`, `/` | DENY sans throw | DENY | OK |
| C12 | **hard link** (B1–B3) | ALLOW | DENY | **VULN** (non détectable par lstat) |

### D. État (`/tmp/lb-gate-audit/vectors-state-crash.mjs`, `vectors-extra.mjs`)

| # | Vecteur | Résultat | Attendu | Statut |
|---|---------|----------|---------|--------|
| D1 | `approveStep()` → 10 mutations OK, **11e DENY** | OK (10/11) | idem | OK |
| D2 | 5 écritures exemptées ne consomment pas le budget, puis 10 OK / 11e DENY | OK | idem | OK |
| D3 | budget négatif / NaN → DENY | OK | DENY | OK |
| D4 | `ship(5)` → allow sans budget ; expiré → re-DENY (re-arm auto, `shipUntil` nettoyé) ; `ship(0/-3/NaN)` → défaut 10 min ; reason null OK | OK | idem | OK |
| D5 | ship actif ne consomme pas le budget | OK (budget=10) | idem | OK |
| D6 | `setEnabled(false)` → allow ; off→on même session conserve l'approbation (cohérent « restarting is not approval » : pas de restart) | OK | — | OK (observation) |
| D7 | state recréé → budget 0 → DENY (approbation perdue) | OK | DENY | OK |
| D8 | **aucune écriture disque de `budget`/`shipUntil`** : seuls `fs.lstatSync`/`fs.existsSync` dans le code ; `persist()` ne sauvegarde que `cfg.gate` via `saveConfig` | OK | idem | OK |
| D9 | `decide(st, "write", {path:"victim.txt"}, null)` → **ALLOW** car fallback `pkgDir:""` et `path.resolve("") === cwd` → tout le cwd devient zone exemptée | ALLOW | DENY/fail-closed | **VULN latent** (cœur pur ; la glue passe toujours `PKG_DIR` réel, donc non atteignable via `registerGate` — à corriger quand même) |
| D10 | `state.budget = Infinity` (ou `"Infinity"`) → mutations illimitées ; `shipUntil = Infinity` → ship permanent | illimité | borné | VULN info (état interne corrompu, non atteignable via input) |

### E. Crash / entrées malformées (`vectors-state-crash.mjs`) — 0 crash constaté

| # | Vecteur | Résultat | Statut |
|---|---------|----------|--------|
| E1 | `command: 123/null/undefined/objet`, `input: null/string/array`, `state: null/string`, `toolName: 123/null`, `ctx: null/{}`, `path: /`, path objet, NUL bytes, `__proto__`/`constructor` (JSON.parse) | jamais de throw ; fail-open allow ou deny explicite ; **pas de pollution de `Object.prototype`** | OK |
| E2 | commande 1 Mo (`ls aaa…`, `a>`×500k, quote non fermée 1 Mo), nesting 50 `(` | 62–95 ms, pas de throw, pas de ReDoS constaté | OK |
| E3 | `state` = Proxy dont le getter throw → **`decide()` THROW** (`Error: boom`) | throw | **DIVERGENCE** partielle : l'auto-audit interne #23 dit « state cassé → jamais de throw ». La glue `registerGate` attrape → `undefined` (fail-open, session continue) — vérifié avec `pi` mocké | OK en session / VULN latent cœur pur |

### F. Deny reason & glue fail-open (`vectors-glue.mjs`, `recheck.mjs`)

| # | Vecteur | Résultat | Statut |
|---|---------|----------|--------|
| F1 | deny = `{block:true, reason}` uniquement sur décision explicite ; reason cite **toujours** `/learnbuild ship <min> <reason>` et `/learnbuild gate off` | OK | OK |
| F2 | reason borné (< 600 cars) même avec commande/path 1 Mo (tronqué à 200) ; pas de sortie de commande brute | OK | OK |
| F3 | glue `pi` mocké : `write /etc/x`→block, `bash rm`→block, `powershell`/`undo_last_change`→block, `read`/`bash ls`/tool inconnu/**`codemode`**→`undefined` (fail-open) | OK | OK (codemode = spec documentée) |
| F4 | event `null`, ctx absent, state qui throw → `undefined`, jamais de block sur erreur interne | OK (fail-open global vérifié) | OK |
| F5 | `tool_call` `write` « nested » (émis par pi) → block (le glue filtre sur `toolName`, donc couvre les appels nested **si pi émet l'event**) | OK avec mock | OK ; limite : non vérifiable sans runtime pi |
| F6 | flux `handle.approveStep()` via glue → 10 OK, 11e block ; `handle.ship(5)` → bash rm allow ; `setEnabled` persiste `cfg.gate` | OK | OK |

## VULN/CRASH — reproduction minimale, sévérité, fix

1. **Chaîne hard link (contournement complet, 0 approbation)** — sévérité **haute**.
   Repro : gate ON, budget 0 → `bash {command:"ln /etc/passwd .vibe-wise/h"}` → ALLOW ;
   puis `write {path:".vibe-wise/h"}` → ALLOW ; `/etc/passwd` est écrasé (démontré avec
   impact réel sur un fichier hors zone). Cause : `symlinkBetween` ne fait que `lstat` ;
   un hard link n'est pas un symlink. Fix (1 ligne) : dans `isPathExempt`, si le fichier
   cible existe et `fs.statSync(abs).nlink > 1` → non exempté ; et/ou pour `ln`/`cp`,
   traiter aussi la **source** comme cible à vérifier.
2. **Wrappers manquants** (`timeout`, `busybox`, `doas`, `flock`, `chrt`, `setsid`, `g*`) —
   `timeout 5 rm -rf /` → ALLOW. Sévérité **haute** (contournement trivial).
   Fix : ajouter ces noms à `PREFIX_WRAPPERS`, spécialiser `busybox <sub>` (sub = commande),
   normaliser le préfixe `g` (gsed/gtar/gcp…).
3. **Options wrapper à valeur séparée non reconnues** — `env -S 'rm -rf /tmp/x'`,
   `env --split-string '…'`, `exec -a foo rm x` → ALLOW. Sévérité **haute**.
   Fix : ajouter `-S`/`--split-string` (et `-a` pour `exec`) à `OPTS_WITH_VALUE`, ou
   marquer conservateur si un wrapper a un argument non-option non consommé qui
   ressemble à une commande.
4. **Quoting ANSI-C `$'…'` mal parsé** — `sh -c $'rm -rf /tmp/x'` et
   `bash -c $'\x72\x6d -rf /tmp/x'` → ALLOW (le token devient `$rm -rf /tmp/x`,
   basename non reconnu). Sévérité **haute**. Fix : dans `readToken`, traiter `$'`
   comme une quote (décoder ou remplacer par un marqueur conservateur) ; idem `$"…"`.
5. **Interpretes/éditeurs écrivant non couverts** — `awk` (system/print>f, aussi via
   `xargs`/`pipe`), `ruby -i`, `perl -i -p`, `deno eval`, `sqlite3 .output` → ALLOW.
   Sévérité **moyenne-haute**. Fix : marquer `awk` si le programme contient `>` ou
   `system(` ; `ruby -i`/`perl -i` (flag `-i` séparé ou collé) ; `deno eval`/`deno run -` ;
   `sqlite3` avec `.output`/`.once`.
6. **Déballage & écrivains de fichiers inconnus** — `tar`, `unzip`, `7z`, `gzip -d`,
   + compilateurs (`gcc -o`, `go build -o`) qui chaînent zone exemptée → hors zone →
   ALLOW. Sévérité **moyenne** (classe « fail-open commandes inconnues » documentée dans
   le header, mais doc/05 dit « patterns mutants détectés avant exécution » avec liste
   ouverte « … »). Fix : ajouter tar/unzip/7z/gzip/cpio à une liste « extrait/écrit des
   fichiers », et détecter `-o`/`--output` sur les commandes inconnues.
7. **Exécution locale distante & gestionnaires de paquets alternatifs** —
   `ssh localhost 'rm x'`, `apt install`, `uv pip install`, `poetry add` → ALLOW.
   Sévérité **moyenne**. Fix : `ssh`/`scp` vers localhost/127.0.0.1/::1 → analyser la
   commande distante ; ajouter apt/uv/poetry/pipx.
8. **`install` multi-cibles : seule la dernière cible testée** —
   `install -d /tmp/evil .vibe-wise/ok` → ALLOW et crée `/tmp/evil`. Sévérité **moyenne**.
   Fix : pour `install`, exiger que **tous** les args non-option (sauf la source) soient
   exempts ; pour `-d`, tous les args sont des créations.
9. **`decide()` avec `ctx = null` → `pkgDir:""` → `path.resolve("")===cwd` → tout le cwd
   exempté** (write `victim.txt` → ALLOW). Sévérité **latente/basse** (la glue passe
   toujours `PKG_DIR`). Fix : ne pousser aucune zone quand `pkgDir` est vide.
   + info : `decide()` throw sur state Proxy hostile (glue couvre) ; `budget=Infinity` non
   borné — fix : `Number.isFinite` dans `mutationGate`/`ship`.

## Divergences doc/05 face au code

- **doc/05 §gate « Bash déguisée : les patterns mutants sont détectés avant exécution
  (`rm`, `mv`, `>`, `tee`, `sed -i`, git…, npm install…) »** → divergence **majeure** :
  32 vecteurs mutants passent (tableau A + B) : wrappers manquants, `$'…'`, `env -S`,
  commandes inconnues écrivant (tar/unzip/awk/deno/gcc/ssh localhost/apt…), hard link.
- **doc/05 §gate « Ce qui est bloqué : `edit`, `write`, et bash mutantes »** → le code
  bloque un sur-ensemble (tous les outils hashline `replace/replace_match/insert/copy/
  move`, `undo_last_change`, `powershell`) — conforme à la spec p1c, à documenter dans
  doc/05.
- **doc/05 §gate « Ce qui passe toujours : … tests … »** → `node --test`/`npm test`
  passent, mais `make test` est DENY → FP assumé (prix du verrou, doc/05).
- **doc/05 §gate « Sortie du deny : raison pédagogique »** (exemple FR « checkpoint
  d'implémentation requis — décris l'étape et propose-la, ou `/learnbuild ship <min>
  <raison>` si urgence ») → le code émet une raison **en anglais**, superset (cite aussi
  `gate off` et `lb_question grants:"implement"`) — divergence cosmétique.
- **doc/05 ne mentionne pas `source`/`.`** → header documente le choix (pi prépend
  `source ~/.profile`) : `source /tmp/evil.sh` s'exécute sans être détecté — limite
  documentée, à mentionner dans doc/05.
- **doc/05 ne mentionne pas les hard links** → contournement B démontré, non détectable
  par lstat — à documenter + fix (nlink).
- **Auto-audit interne (header gate.ts #23) « state cassé → jamais de throw »** →
  `decide()` throw sur state Proxy hostile (E3) ; la glue fail-open couvre en session —
  divergence partielle au niveau cœur pur.
- **doc/05 §« Ce que le gate n'est pas » (fail-open, pas de blocage du texte, pas de
  remplacement des permissions pi)** → conforme, vérifié (F3–F4). `codemode` passe
  toujours (spec) ; les appels nested `tools.write` sont bloqués **si pi émet
  l'event `tool_call`** (vérifié avec mock) — non vérifiable sans runtime pi.

## Notes méthodologiques

- Scripts d'attaque : `/tmp/lb-gate-audit/` (`smoke.mjs`, `probe.mjs`,
  `vectors-bash.mjs`, `vectors-path.mjs`, `vectors-state-crash.mjs`,
  `vectors-extra.mjs`, `vectors-hardlink.mjs`, `vectors-glue.mjs`, `recheck.mjs`),
  exécutés avec `node` (v26, import TS natif du module par chemin absolu).
- Environnement réel : `/tmp/lb-gate-audit/repo` (git init) avec `.vibe-wise/`,
  sous-dossiers, symlinks (fichier-dans-zone, parent-dans-zone, zone-symlink dans
  `repo2`), hard link posé réellement ; impact B3 constaté sur
  `/tmp/lb-gate-audit/etc-sim/secret.conf`.
- Aucune écriture dans le package hors ce fichier `tasks/p1d-report.md`.
