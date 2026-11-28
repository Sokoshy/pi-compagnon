# Rapport p1e — Correctifs du gate (réponse à l'audit p1d)

Agent SECURITY, auteur-intégrateur de `extensions/gate.ts`. Cible : les 9 classes de
contournement du rapport `tasks/p1d-report.md` (32 vecteurs gagnants : A1–A27 + B1–B3
+ D9 + E3). **Un seul fichier modifié dans le package : `extensions/gate.ts`** (style et
architecture conservés : cœur pur + glue, header à jour, tableau auto-audit étendu de
24 à 36). Scripts de vérification : `/tmp/lb-gate-fix/` (`run-all.sh`, `regress-vectors.mjs`,
`regress-state.mjs`, `check-import.mjs` + rejoues des scripts d'attaque
`/tmp/lb-gate-audit/`). Aucun sous-agent lancé.

## Correctifs appliqués (numérotation = rapport p1d)

1. **Hard link (B1–B3, critique)** — `isPathExempt` : si la cible existe et que
   `fs.statSync(abs)` montre `nlink > 1` (et que ce n'est pas un répertoire — un dossier
   a toujours nlink ≥ 2) → NON exemptée. `ln` sans `-s` pousse source ET cibles dans
   `scan.targets` (la source hors zone → deny) ; `cp -l/--link` traité comme `ln`.
   `ln <hors-zone> <zone>` → DENY sans approbation.
2. **Wrappers manquants (A1–A7)** — `timeout`, `busybox`, `doas`, `flock`, `chrt`,
   `setsid` ajoutés à `PREFIX_WRAPPERS` ; valeurs positionnelles consommées
   (durée `timeout`, priorité `chrt`, fichier lock `flock` ; `time -p/-v` = flags sans
   valeur) ; `flock -c` analysé comme commande ; préfixe GNU `g` normalisé
   (`gsed`→`sed`, `gtar`→tar, `gcp`→`cp`) quand le nom sans `g` est connu
   (`git`/`grep`/`gzip` intacts).
3. **Options à valeur séparée (A8–A10)** — `-a` (`exec -a`) et `--split-string`
   ajoutés à `OPTS_WITH_VALUE` ; `env -S`/`--split-string` : le contenu est une
   **commande**, analysé récursivement (`scanCommand`).
4. **Quoting ANSI-C (A11–A12)** — `readToken` décode `$'…'` (`\xNN`, `\NNN` octal,
   `\\`, `\'`) ; le contenu décodé fait partie du mot (payload de `-c` analysée) ;
   `$"…"` traité comme une double quote. `bash -c $'\x72\x6d -rf /tmp/x'` → DENY.
5. **Interprètes écrivains (A13–A19)** — `awk`/`gawk`/`mawk` : `system(` ou `>`
   (hors `>=`) dans le programme → mutant (conservateur), y compris via `xargs awk` ;
   `ruby`/`perl` avec flag `-i` (collé `-i.bak` ou séparé) → mutant ; `deno eval`,
   `deno run -` → mutants ; `sqlite3` avec `.output`/`.once`/`.shell` → mutant.
6. **Déballage & compilateurs (A20–A24)** — `tar`/`unzip`/`7z`/`cpio`/`ar`… mutants
   (cibles `-C`/`-d`/`-o` extraites pour l'exemption) ; compresseurs
   `gzip/bzip2/xz/zstd/…` mutants sauf `-c`/`-l`/`-t` purs ; compilateurs
   `gcc/clang/g++/cc/rustc/nasm/ld/…` mutants (cible `-o` extraite) ; `go build/install/…` ;
   **commande inconnue avec `-o`/`--output[= ]` <chemin> → mutant** (cible extraite).
7. **ssh & paquets alternatifs (A23, A25)** — `ssh`/`scp`/`sftp`/`mosh` → mutants
   (conservateur, FP assumé) ; `apt/apt-get/dnf/yum/pacman/uv/poetry/pipx` ajoutés aux
   gestionnaires de paquets mutants.
8. **`install` multi-cibles (A26–A27)** — avec `-d` : tous les args non-option sont
   des cibles ; sinon tous sauf la source. `install -d /tmp/evil .vibe-wise/ok` et
   `install -D src /tmp/copy .vibe-wise/ok` → DENY ; `install -m644 s .vibe-wise/d` → ALLOW.
9. **`pkgDir` vide (D9)** — `isPathExempt` ne pousse aucune zone package si `pkgDir`
   est vide/falsy : `decide(st, "write", {path:"victim.txt"}, null)` → DENY (avant : tout
   le cwd était exempté).
10. **Cœur no-throw (E3) + bornes (D10)** — `decide()` wrappe `decideInner` en
    try/catch → `{ block: false }` (jamais de throw, même state Proxy hostile) ;
    `budget` non fini → 0, sinon clampé `[0, MUTATION_BUDGET]` ; `shipUntil` non fini →
    null, > 24 h → clampé `now + 24 h` ; `ship()` : `minutes` non fini → défaut 10,
    clampé ≤ `MAX_SHIP_MINUTES` (24 h), `now` non fini → `Date.now()`.

## Vérification (obligatoire, exécutée)

| Vérification | Résultat |
|---|---|
| Régression vecteurs p1e (`/tmp/lb-gate-fix/regress-vectors.mjs`, attendus post-fix) | **131/131 OK** — A1–A27, B1–B4, D9, E3 → DENY ; A28 (`source`/`.`) ALLOW doc ; A29 témoins DENY ; A30 lecture seule ALLOW ; A31 `make test` DENY (FP assumé) ; A32 cibles exemptées ALLOW |
| Régression état/glue (`regress-state.mjs`) | **56/56 OK** — budget 10/11, exemptions, bornes D10 (Infinity/NaN/"10"/50 → clamp), ship ≤ 24 h, no-throw (16 entrées malformées), deny reason borné + échappatoires, glue pi mocké (block write/bash-mutant/powershell/undo, allow read/codemode/inconnu/ls, approveStep 10/11, ship, nested write) |
| Rejeu scripts d'attaque originaux `/tmp/lb-gate-audit/` | `vectors-bash.mjs` : **VULN/CRASH 0/65** (était 30/65) ; `vectors-hardlink.mjs` : étapes B1/B2/A26/A27 → `block:true` (les « FAIL » restants sont les assertions de l'ancien comportement vulnérable) ; `vectors-path.mjs` : inchangé (seul FP pré-existant p32 NUL) |
| `node --test tests/state.test.ts` | **30/30 pass** |
| Chargeable en node pur (depuis /tmp, sans node_modules) | **OK** — glue en import dynamique paresseux inchangée ; exports identiques (+ `MAX_SHIP_MINUTES`) |
| `node --check extensions/gate.ts` (TS erasable) | OK |
| Fichier unique modifié dans le package | `extensions/gate.ts` uniquement |

## Écarts / notes

- `fs.statSync` ajouté dans le code (read-only) pour le check `nlink` → l'assertion
  stricte de `recheck.mjs` (uniquement `lstatSync`/`existsSync`) voit désormais
  `statSync` en plus ; l'invariant D8 (AUCUNE écriture disque du state) reste vraie
  (3 appels fs, tous en lecture).
- `budget` non-nombre (ex. `"10"`) → désormais **DENY fail-closed** (0) au lieu de
  consommer puis NaN — changement voulu (D10, `Number.isFinite` strict).
- FP assumés (prix du verrou, doc/05) : `tar -t` (listage) marqué mutant ; `apt list`…
  read-only des gestionnaires de paquets → DENY ; `ssh host git status` → DENY.
- `ln -s <hors-zone> <zone>` reste ALLOW (le symlink est couvert par `symlinkBetween`
  à l'écriture) — conforme à la spec p1e (source check seulement pour `ln` sans `-s`).
- 2 « FAIL » résiduels dans `vectors-glue.mjs` = bugs du script d'audit (index `[0]`
  manquant sur le tableau de handlers ; test du mauvais objet `cfg`) — comportement réel
  vérifié OK dans `regress-state.mjs`.
- Non-objectifs respectés : `source`/`.` non mutants, `codemode`/tools inconnus passent,
  `make test` FP assumé, `.sensible-vibes` non exempté, reason en anglais, glue et
  `index.ts` inchangés (imports toujours valides).
