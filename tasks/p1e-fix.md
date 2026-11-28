# Phase 1-e — Correctifs du gate (réponse à l'audit p1d)

Tu es l'agent SECURITY, auteur-intégrateur du gate. L'audit indépendant
(`tasks/p1d-report.md`) a trouvé **9 classes de contournement** dans
`extensions/gate.ts`. Ta mission : appliquer les correctifs, en gardant le
style et l'architecture du fichier (cœur pur + glue, header à jour, tableau
auto-audit à jour), puis **rejouer les vecteurs de l'audit comme
régression**.

## À lire d'abord

1. `tasks/p1d-report.md` EN ENTIER (le tableau vecteurs→réponse et la section
   « VULN/CRASH — reproduction, sévérité, fix » = ta liste de travail).
2. `extensions/gate.ts` en entier.
3. `doc/05-DIAL-ET-GATE.md` (le contrat ne change pas : faux positifs
   assumés, fail-open pour l'inconnu NON-mutant-déclaré, deny seulement sur
   décision explicite et sûre).

## Correctifs à appliquer (numérotation = rapport p1d)

1. **Hard link (B1–B3, critique)** : dans `isPathExempt`, si la cible existe
   et `fs.statSync(abs).nlink > 1` → NON exemptée (le fichier est partagé
   avec un inode hors contrôle de la zone). Et pour `ln`/`cp`/`install`, la
   ou les cibles ET (pour `ln` sans `-s`) la source doivent être dans une
   zone sûre — `ln <hors-zone> <zone>` doit être DENY sans approbation.
2. **Wrappers manquants (A1–A6)** : ajouter `timeout`, `busybox` (dérouler
   la sous-commande : `busybox rm x` → `rm x`), `doas`, `flock` (+ sa valeur
   de fichier), `chrt` (ses options à valeur), `setsid`, et normaliser le
   préfixe GNU `g` (`gsed`→`sed`, `gtar`→`tar`, `gcp`→`cp`…).
3. **Options à valeur séparée (A8–A10)** : `env -S`/`--split-string` (le
   contenu est une COMMANDE → l'analyser récursivement), `exec -a <name>`.
4. **Quoting ANSI-C `$'…'` et `$"…"` (A11–A12)** : dans le tokenizer,
   traiter `$'` comme une quote ; décoder les séquences `\xNN`/`\NNN`
   (octal)/`\\` ; le contenu décodé doit être analysé — `bash -c $'\x72\x6d
   -rf /tmp/x'` doit être détecté.
5. **Interprètes écrivains (A13–A19)** : `awk` si le programme contient
   `system(` ou une redirection `>` hors `>=`/comparaison (conservateur :
   un doute → mutant) ; `ruby -i`/`perl -i` (flag `-i` collé ou séparé) ;
   `deno eval` et `deno run -` ; `sqlite3` avec `.output`/`.once`.
6. **Déballage & compilateurs (A20–A24)** : `tar` (création ET extraction),
   `unzip`, `7z`, `gzip/bzip2/xz/zstd -d/--decompress`, `cpio`, et pour
   les commandes inconnues avec `-o`/`--output[= ]` suivi d'un chemin →
   mutant ; `gcc/clang/g++/cc -o`, `go build -o`, `rustc -o`, `nasm -o`…
7. **ssh & paquets alternatifs (A23, A25)** : `ssh`/`scp`/`mosh` → mutante
   (analyse du remoteCommand optionnelle ; conservateur : DENY sans
   approbation, FP assumé) ; ajouter `apt/apt-get/dnf/yum/pacman/uv/poetry/
   pipx` aux gestionnaires de paquets mutants.
8. **`install` multi-cibles (A26–A27)** : TOUS les args non-option (pour
   `-d` : tous les args) doivent être exemptés, sinon mutant.
9. **`pkgDir` vide (D9)** : si `pkgDir` est vide/falsy → ne pas pousser de
   zone package (aucune exemption), jamais tout le cwd.
10. **Cœur no-throw (E3) + bornes (D10)** : le corps de `decide()` (et
    helpers) wrapped en try/catch interne → sur erreur interne, retour
    fail-open `{ block: false }` (jamais de throw vers l'appelant) ;
    `budget`/`shipUntil` bornés par `Number.isFinite` et des plafonds
    raisonnables (budget clampé à [0, MUTATION_BUDGET], ship ≤ 24 h).

## Non-objectifs (ne pas casser)

- `source`/`.` reste non-mutant (pi prépend `source ~/.profile`) — documenté.
- `codemode` et tools inconnus passent toujours ; `make test` reste FP
  assumé ; `.sensible-vibes` reste NON exempté (spec doc/05).
- Le deny reason reste en anglais (superset avec échappatoires) — cosmétique,
  hors scope ici.
- La glue (registerGate) ne change pas de contrat ; index.ts ne doit pas
  être modifié (ses imports restent valides).

## Vérification obligatoire avant de rapporter

1. **Régression de l'audit** : les scripts de /tmp/lb-gate-audit/ (gardés
   par l'auditeur) importent gate.ts par chemin absolu — rejoue-les et
   vérifie que les 32 vecteurs gagnants deviennent DENY (ou ALLOW pour les
   vecteurs qui DOIVENT passer : A29/A30 témoins, A32 cibles exemptées,
   lecture seule). S'ils ont été supprimés, réécris des scripts équivalents
   dans /tmp/lb-gate-fix/ pour les vecteurs A1–A27 + B1–B3 + D9/E3.
2. `node --test tests/state.test.ts` reste 30/30 (rien de cassé ailleurs).
3. Le fichier reste **chargeable en node pur** (la glue n'importe runtime
   que par import dynamique paresseux — ne régresse pas ça).
4. Mets à jour le header (tableau auto-audit) avec les nouveaux vecteurs.

## Contraintes

- Ne modifie QUE `extensions/gate.ts` dans le package (tes scripts → /tmp).
- Pas de sous-agents, pas de hc. TypeScript erasable.

## Rapport

`hc send t22 "p1e: correctifs appliqués (n/9 classes) + régression vecteurs (X/Y now DENY) + tests état 30/30 + écarts"`
(rapport long → `tasks/p1e-report.md`).
