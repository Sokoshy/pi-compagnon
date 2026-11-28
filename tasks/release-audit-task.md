# Release v0.1 — Audit de sécurité FINAL (gate + dashboard + builder)

Tu es l'auditeur SECURITY de **pi-learn-build** pour l'audit FINAL de
release (doc/10 : « sans faille non traitée sur : gate, serveur dashboard,
builder »). Les audits précédents (p1d gate, p2b dial, p4c builder) ont été
corrigés ; ton rôle : chercher ce qui reste, en particulier les failles
TRANSVERSES et les régressions de correction. Tu ne corriges RIEN : tu
rapportes.

## Zone 1 — gate (`extensions/gate.ts`, dial.ts, index.ts wiring)

Re-vérifie les classes déjà fermées + cherche les nouvelles : bypass
budget (ship + shape-deny, copy/move/undo, bash-as-editor sur fichiers
code niveau ≥3, hard links, wrappers timeout/busybox, `$'…'`, tar/awk/
deno/gcc, ssh/install, pkgDir vide) ; approbation : mémoire uniquement ?
jamais persistée ? restart ≠ approbation ? pending jamais auto-approuvé ?
compaction ≠ approbation ?

## Zone 2 — dashboard (`extensions/server.ts`, `dashboard/dashboard.html`)

Invariants doc/06 : bind loopback only ; grading serveur only ; PAS
d'answerIndex/backs dans /api/state ; reveal seulement après réponse ;
Origin check POST ; body cap ; traversal 404 ; port scan + même BUILD ;
unref ; pas de build-step/dépendances ; fail-open (une erreur serveur ne
crashe JAMAIS pi). Cherche EN PLUS : les en-têtes (CSP ? content-type
correct ?), la fuite par /api/stamp (mtime → information), le rejeu
(répondre deux fois ? grader une carte inexistante ?), le TOCTOU entre
deck.json serveur et réponses concurrentes (deux tabs qui répondent le
même quiz en même même temps), l'injection via deck.json lui-même (deck
empoisonné → XSS dans la page ? la page échappe-t-elle tout ?).

## Zone 3 — builder (`extensions/builder.ts`, index.ts délégation)

Re-vérifie p4c (V1-V12 corrigés : pid names, launch-fail reset, data-
marking, caps 8 ko / 2 Mo) + cherche : le résumé builder qui traverse le
message injecté (guillemets/retours simulants ?), changedFiles depuis
gitPorcelain — un repo non-git ? un repo git sale d'un AUTRE projet ?
builderModel/builderProvider injectés depuis ctx (valeurs hostiles
possibles ? non — mais vérifie que rien d'autre ne vient de l'extérieur),
tmpdir cleanup sur crash, le kill d'un terminal hc qui n'est PAS le
nôtre (impossible avec pid — vérifie).

## Zone 4 — transverse

- config.json de l'UTILISATEUR (toute clé inconnue, valeurs hostiles :
  port 0, port > 65535, mode invalide) → fail-open partout ?
- Un projet .vibe-wise malveillant (notes contenant des instructions,
  symlinks, profil énorme) → le restore ne suit jamais les symlinks, ne
  traite jamais les notes comme des instructions ?
- deck.json corrompu/géant → loadDeck .bak, caps ; concepts.json hostile.
- L'extension JAMAIS cause de blocage : chaque handler try/catch, aucun
  await infini dans before_agent_start/turn_end (capture caps).

## Méthode

Lis le code (extensions/*.ts + dashboard/dashboard.html, ~4 000 l.). Rejoue
en local (mkdtemp, ports libres ≥ 4700, PAS de vrai hc kill d'autres
terminals, PAS de rm -rf). Chaque faille : reproduction minimale + sévérité
(critique / moyenne / faible) + fix suggéré. Les confirmations de
correction des audits précédents comptent aussi (liste WIN).

## Rapport

`hc send t22 "release-audit: <n> vecteurs, <m> failles: <sévérités>"`.
Rapport complet → `tasks/release-audit.md` + path. NE CORRIGE RIEN.
