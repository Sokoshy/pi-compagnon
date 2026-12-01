# 05 — Dial d'autonomie & gate

> Spécification v0.1. Source : socratiskill (dial unique + gate `PreToolUse`), adapté : polarité **approbation** (par défaut l'IA écrit, le gate protège le flux de validation, pas l'inverse).

## Le dial (niveaux 0–5)

| Niveau | L'IA écrit… | L'humain écrit… | Checkpoints | Usage type |
|---|---|---|---|---|
| **0** | (mode off) | — | — | Apprentissage désactivé |
| **1** *(défaut)* | Tout ; l'humain conçoit et valide chaque étape | Rien | Build/Design/Implementation complets | « l'IA build, je valide » |
| **2** | Tout, avec quelques trous marqués `À COMPLÉTER (à toi)` | Les petits trous désignés | Complets | Se mouiller les pieds |
| **3** | Squelettes, signatures, config ; **pas les corps** | Les corps de fonctions | Design + review du squelette | Pratiquer l'écriture |
| **4** | Hints, exemples courts (≤ 8 lignes), review | Presque tout | Design + review pas à pas | Transition |
| **5** | Rien (questions, review, hints) | Tout | Design + drills (`/compagnon review`) | Philosophie « chiron » |

Règles :
- Persisté dans `~/.compagnon/pi/config.json` ; changement via `/compagnon level N` ou en chat.
- Au niveau ≥ 3, le gate (si on) bloque aussi **l'écriture par l'IA** des parties réservées à l'humain (shape-check simple : gros blocs ajouts dans un corps de fonction → deny avec raison + hint ladder L0–L4 à la demande).
- Niveau 0 ⇔ `mode off` (cohérence garantie : `level 0` met mode off ; `mode off` met level 0 ; sans casser pause/resume du skill).

## Le gate mécanique (optionnel, défaut off)

**Polarité approbation** : au niveau 1, les tools d'écriture sont bloqués **tant qu'aucun checkpoint d'implémentation n'a été validé pour l'étape en cours**, et re-bloqués après un budget de mutations.

| Aspect | Spécification |
|---|---|
| Ce qui est bloqué | Tous les tools d'écriture : `write`, `edit`, `replace`, `replace_match`, `insert`, `copy`, `move`, `undo_last_change`, `powershell`, et bash mutantes (`rm`, `mv`, `cp`, `>`, `tee`, `sed -i`, `ln`, `git commit|push|checkout`, tar/unzip/gzip -d, npm/apt install, ssh, interprètes `-e`/`-i`, `$'…'`, wrappers `timeout`/`busybox`/`env`/`sh -c`…), quand aucune approbation active. Hard links (nlink > 1) non exemptés ; `source`/`.` toléré (pi prépend `source ~/.profile`) |
| Ce qui passe toujours | `read`, `grep`, `find`, `ls`, bash lecture seule, tests, git status/diff/log |
| Exemptions de chemins | `.compagnon/**` (notes), `~/.compagnon/pi/**` (deck/config/concepts du harnais), fichiers du package |
| Budget | Une approbation « Implement this step » = **10 mutations** max ; épuisé → re-bloqué, checkpoint suivant requis (le builder consomme son propre budget, pas celui du principal) |
| Approbation perdue | Restart / nouvelle session → plus d'approbation → checkpoint re-présenté (« restarting is not approval ») |
| Échappatoires | `/compagnon ship [min] <raison>` (raison obligatoire, jamais questionnée, re-armement auto) ; `/compagnon gate off` ; deny qui cite toujours les échappatoires dans sa raison |
| Sortie du deny | `{ block: true, reason: "…" }` avec raison pédagogique : « checkpoint d'implémentation requis — décris l'étape et propose-la, ou `/compagnon ship <min> <raison>` si urgence » |
| Bash déguisée | Les patterns mutants sont détectés **avant** exécution (pas après) ; `echo x > f`, `tee`, backticks vers fichiers → deny. Faux positifs assumés (prix du verrou) : amortir par `ship` |

## Ce que le gate n'est pas
- Il ne bloque pas le **texte** (l'IA peut toujours montrer du code dans le chat).
- Il ne remplace pas les permissions pi du projet (elles s'appliquent en plus).
- Fail-open : une erreur du gate ne doit jamais empêcher de coder (deny uniquement sur décision explicite et sûre).

## Interactions builder ↔ gate
Pendant qu'un builder (hc/subagent) tourne sur une étape approuvée, le gate de l'agent principal reste armé → pas de conflit de fichiers ; l'approbation est scopée à l'étape, pas à la session.
