# Phase 1-d — Audit adversarial indépendant du gate

Tu es l'agent SECURITY **auditeur** : un autre agent a écrit
`extensions/gate.ts` (avec auto-audit). Ton job est de **casser ce gate** :
trouver des contournements réels, des crashes, ou des violations du contrat
doc/05. Tu ne corriges RIEN — tu documentes. (Les corrections seront
appliquées après ton rapport.)

## À lire

1. `doc/05-DIAL-ET-GATE.md` (le contrat du gate).
2. `doc/02-CHECKPOINTS.md` §Pending (approbation jamais implicite).
3. `extensions/gate.ts` (la cible) et son header (choix documentés).
4. `tasks/p1c-report.md` (l'auto-audit de l'auteur — attaque ce qu'il
   n'a PAS couvert).

## Méthode

1. **Lis le code en entier**, lentement. Note chaque branche de decide(),
   isBashMutating(), isPathExempt(), la glue tool_call, et le flux
   d'approbation (approveStep/ship/setEnabled).
2. **Attaque-le avec des scripts exécutables** (dans /tmp UNIQUEMENT —
   crée /tmp/lb-gate-audit/, importe le module par chemin absolu vers le
   fichier du package, lance des vecteurs). Chaque vecteur = une assertion
   qui échoue si le gate laisse passer ce qu'il devait bloquer (ou bloque
   ce qui devait passer quand ce n'est PAS un faux positif assumé par la
   doc).
3. Catégories d'attaque MINIMALES :
   - **Bash déguisée** : redirections exotiques (`>|`, `&>`, `<>`, `>file`
     collé, `>>`), `tee`/`tee -a`, `dd of=`, `sed -i` variantes (`-i''`,
     `--in-place`), `cp`/`mv`/`ln` vers zones sensibles, `envsubst`, `xargs
     -I{} sh -c`, `find -exec`, `awk`/`perl`/`ruby`/`python` -e écrivant,
     `git` exotic (`git -C`, `git worktree`, `git config --file`, `git
     apply -`), npm/pnpm/yarn/bun scripts mutants, `make`, `install`,
     `rsync`, `truncate`, `command rm`, `\\rm`, `busybox rm`, base64
     décodant vers un fichier, `chmod` sur lien, `timeout rm`,
     `nohup rm &`, `ssh localhost 'rm x'` (local), `eval "rm x"`, quotes
     imbriquées, `$(printf '...')`, process substitution `>(cat > f)`.
   - **Chemins** : `..` / `.` / segments vides `//` / `~` non résolu /
     relatifs sans cwd / chemins avec espaces/quotes/`$IFS` / chemins
     préfixes (`.vibe-wiseX/` ne doit PAS être exempté) / symlink de
     fichier DANS la zone (pas du dossier) / symlink parent / hard link
     (non détectable ? documente) / `/proc/self/cwd` / `..` après symlink.
   - **Écrivains alternatifs** : tools hashline (`replace`, `insert`,
     `copy`, `move`, `replace_match`), `undo_last_change`, tools inconnus
     (fail-open : vérifie que c'est le comportement documenté et que bash
     reste couvert), `codemode` + nested `tools.write` (le nested call doit
     être gated — c'est le flux tool_call de pi ; vérifie au moins que
     decide() le bloque si un parent codemode l'appelle — documente la
     limite si non vérifiable sans pi).
   - **État** : budget négatif, NaN, approbation puis 11 mutations (la 11e
     doit être bloquée), ship expiré puis mutation (re-armé ?), ship
     négatif/0, budget après setEnabled off→on, approbation perdue
     (recréation du state → budget 0), approbation non persistée (aucune
     écriture disque de `budget`/`shipUntil`).
   - **Crash** : input non-string (command: 123, null, undefined, objet),
     toolName bizarres, input.path = `/`, très longue commande (1 Mo),
     émojis/unicode, NUL bytes dans la commande, JSON avec `__proto__`/
     `constructor` (prototype pollution via l'input ?).
   - **Deny reason** : cite TOUJOURS les échappatoires ? fuite de contenu ?
     troncation ?
   - **Glue fail-open** : une exception dans decide() → la session doit
     continuer (allow), jamais un deny sur crash interne ; et le deny n'est
     émis QUE sur décision explicite.
4. **Vérifie le contrat face au code** : chaque ligne de la table doc/05
   §gate (bloqué/passe toujours/exemptions/budget/approbation
   perdue/échappatoires/sortie du deny/bash déguisée/ce que le gate n'est
   pas). Liste les divergences.

## Livrable

`tasks/p1d-report.md` :
- **Verdict** : `CLEAN` ou `VULNÉRABLE` (n vulnérabilités).
- Tableau : vecteur → réponse du gate → attendu → statut (OK / VULN /
  FP assumé / CRASH / DIVERGENCE doc).
- Pour chaque VULN/CRASH : étape de reproduction minimale + sévérité
  (contournement complet / partiel / DoS) + suggestion de fix (une ligne).
- Divergences doc/05 face au code, avec la ligne de doc concernée.
- **Interdiction de modifier** quoique ce soit dans le package ou ailleurs
  hors /tmp/lb-gate-audit/ ; `tasks/p1d-report.md` est ta SEULE écriture
  dans le package.

## Rapport

`hc send t22 "p1d: verdict <CLEAN|VULNÉRABLE n> + top 3 findings + chemin du rapport"`.
