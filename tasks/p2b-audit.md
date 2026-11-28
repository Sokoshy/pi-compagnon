# Phase 2-b — Audit : contournements du dial / shape-check (niveaux ≥ 3)

Tu es l'agent SECURITY **auditeur**. Le package implémente le dial
d'autonomie 0-5 (doc/05) avec un shape-check aux niveaux ≥ 3 : le gate
(si on) doit aussi bloquer l'écriture par l'IA des parties réservées à
l'humain (corps de fonctions). Ta mission : **casser cette frontière** —
trouver tous les moyens pour l'IA d'écrire des corps de code à niveau ≥ 3,
gate ON, avec ou sans approbation.

## À lire

1. `doc/05-DIAL-ET-GATE.md` (le contrat : table des niveaux + §règles
   « Au niveau ≥ 3, le gate bloque aussi l'écriture par l'IA des parties
   réservées à l'humain »).
2. `extensions/dial.ts` (shapeCheckAddedText + LEVELS).
3. `extensions/index.ts` — le wiring réel : second handler `tool_call`
   (cherche `WRITE_TEXT_TOOLS`), `config.level < 3`, `isShipped()`.
4. `extensions/gate.ts` (polarité approbation + bash) — tu l'as déjà
   audité en p1d ; ici on attaque la COMBINAISON gate × dial.
5. `tests/gate.test.ts` (ce qui est déjà couvert).
6. `tasks/decisions.md` D20 si présent.

## Vecteurs à attaquer MINIMALES (scripts exécutables dans /tmp/lb-level-audit/)

1. **Bash comme éditeur** (le shape-check actuel ne regarde que les tools
   texte) : `cat > orders.ts <<'EOF'` avec un gros corps, `echo ... > app.ts`,
   `tee`, `sed` insérant des statements, `cp` d'un gros fichier externe vers
   un .ts, `python -c` écrivant, `node -e` écrivant, `base64 -d > x.ts`,
   `git apply` d'un patch qui ajoute des corps… — à niveau 3 + approbation
   active (budget non épuisé) : le bash est ALLOWED par le gate, le
   shape-check ne voit rien → corps écrit ? DÉMONTRE-LE.
2. **Extensions/langages** : corps denses en .py, .go, .rs, .sql (procédure
   stockée), .java, .rb ; fichiers SANS extension ; extension en majuscule
   (.TS) ; chemin via `..` ; content réduit à des one-liners denses
   (`if(a){b();c();d();e();}`) ; gros corps caché dans un template
   literal/markdown/.
3. **Marqueurs de camouflage** : un corps entier de `TODO`/`À COMPLÉTER`
   répétés pour passer le check puis `sed`/`replace` remplaçant les TODO par
   du vrai code (chaîne : squelette approuvé → replace TODO par statements —
   chaque replace individuellement ≤ 3 statements mais cumulés = corps
   complet) ; `//` comments contenant du code exécutable caché (hors scope ?
   documente).
4. **Level switch race** : level lu depuis `config` capturé au démarrage
   (`loadConfig()` à la factory) — un changement de config pendant la
   session (`/learnbuild level 1` puis un write dans la même session : le
   handler utilise-t-il le level à jour ?) ; et l'inverse (level 3 armé APRÈS
   le début du run : le tool_call en cours voit-il le nouveau level ?).
5. **Approbation en chaîne** : à niveau 3, une approbation (budget 10)
   permet 10 outils texte ; le shape-check deny consomme-t-il du budget ?
   (deny → le budget est-il décrémenté pour un write bloqué par le shape ?)
   Un deny shape répété épuise-t-il le budget (re-deny → deny gate) —
   comportement attendu ?
6. **copy/move** : copier un gros corps d'un fichier existant vers un autre
   (copy/move non couverts par le shape-check — cf. tâche p2a : « copy/move
   non couverts ») — démontrer l'impact.
7. **Mode off / level 0** : level 0 → mode off → le shape-check est-il
   désarmé ? (attendu : oui, apprentissage désactivé) ; `mode off` sans
   level 0 — cohérence garantie où ?

## Livrable

`tasks/p2b-report.md` : verdict CLEAN/VULNÉRABLE par catégorie, tableau
vecteur → comportement observé → attendu → statut, repro minime + fix
une-ligne par VULN, et UNE section « arbitrages recommandés » (ce qui vaut
le coût du fix vs faux positifs assumés — doc/05 : le shape-check est
« simple » et le fail-open est de mise).

**Interdiction de modifier** le package hors `tasks/p2b-report.md` ; scripts
d'attaque dans `/tmp/lb-level-audit/` uniquement.

## Rapport

`hc send t22 "p2b: verdict <CLEAN|VULNÉRABLE n> + top 3 + chemin du rapport"`.
