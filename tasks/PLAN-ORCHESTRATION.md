# PLAN — Implémentation de `pi-learn-build` (orchestration par sous-agents hc)

> Plan validé par l'utilisateur le 2026-11-28. À donner tel quel à un agent frais.
> Le contrat fonctionnel est `../README.md` + `../doc/00→11` ; ce plan ne couvre que l'orchestration.

## 0. Ta mission

Tu implémentes **pi-learn-build**, un package pi (skill + extension) qui fait apprendre le dev en construisant une app où **l'IA écrit le code et l'humain conçoit/valide** (checkpoints), avec dashboard web, deck SM-2, dial d'autonomie et gate optionnel. **Le design est fini, les décisions sont prises — tu ne rediscutes rien, tu implémentes le contrat.**

**Lis AVANT toute action, dans cet ordre :**
1. `README.md` (contrat utilisateur)
2. `doc/` — **tous les fichiers 00→11** (00-VISION, 01-PARCOURS, 02-CHECKPOINTS, 03-ETAT, 04-COMMANDES, 05-DIAL-GATE, 06-DASHBOARD-SM2, 07-BUILDER, 08-PORTABILITE, 09-ARCHITECTURE, 10-PHASES-CRITERES, 11-SOURCES)
3. `~/research/RESUME-A-Z.md` + `~/research/spec-v3.md` ; au besoin `merge-design-v2.md`, `three-way-v2.md`, `portability.md`
4. Docs pi locales : `/home/sokoslay/.local/share/mise/installs/pi/1.7.0/pi/docs/` (extensions.md, tui.md, skills.md, rpc.md) + `examples/` (question.ts, permission-gate.ts, subagent/, rpc-client.ts)

## 1. Règles d'or

1. **Phases strictement séquentielles 0→5** (doc/10). Une phase ne commence que si la précédente passe ses critères d'acceptation. Tu peux t'arrêter entre deux phases et demander à l'utilisateur.
2. **Le contrat, c'est `doc/`.** Tout écart découvert → demande à l'utilisateur ; ne décide pas seul d'un changement de comportement.
3. **Interdits absolus** (doc/09) : aucune dépendance à Context7, Python, MCP, service distant ; **le code ne dépend jamais de herdr-app** (hc = adaptateur builder optionnel avec fallback subagent) ; dashboard = HTML statique sans build step ; pas de parsing d'écran/stderr ; timeouts sur tous les dialogs sans UI.
4. **Réconciliation doc↔code à la fin de CHAQUE phase** (doc/10 §Release) : relis README + doc/ et corrige tout ce qui a divergé (noms de commandes, défauts, formats).
5. **Tests obligatoires** : modules purs → `node --test` ; smoke TUI / print / json / rpc à chaque phase (doc/08 §Tests).
6. Tu ne modifies **rien en dehors** de `~/Documents/Projects/Pi/Plugins/pi-learn-build/` (clones de sources → `/tmp`).
7. Les sous-agents écrivent leurs livrables **sur disque** ; ils rapportent via `hc send $HC_TERMINAL_ID`.
8. **Cleanup immédiat et systématique** (voir §3) — aucun terminal orphelin, jamais.
9. Ne relance pas une tâche échouée en aveugle : `hc read` d'abord, comprends, corrige le prompt ou fais la tâche toi-même.
10. Si l'utilisateur n'est pas joignable et qu'un point de doc est ambigu : choisis l'option **la plus fidèle à vibe-wise/learn-with-claude** et note-la dans `tasks/decisions.md`.

## 2. Modèles (provider `mistral`) — assignment validé par benchmarks AA/Noometry/LSCBench

```sh
WORKHORSE: pi --provider mistral --model deepseek-v4-1-flash-1017 --thinking max
SECURITY:  pi --provider mistral --model mistral-large-4 --thinking high
```

- **WORKHORSE (DeepSeek V4.1 Flash 1017, thinking max)** — le cheval de trait : AA Intelligence 32 (vs ML4 26.1), meilleur en Coding (108.6 vs 103.0) ET Agents (111.0 vs 101.7), raisonnement supérieur dans 10/10 catégories partagées (Noometry), ~235 tok/s, 2,5–4,7× moins cher. **~80 % du volume de travail** : ports, `deck.ts`, `question.ts`, `widget.ts`, `state.ts`, `dial.ts`, `capture.ts`, tous les tests, réconciliation doc.
- **SECURITY (Mistral Large 4, thinking high)** — le spécialiste failles : 82 % sur « reproduire une vraie vulnérabilité + patcher » (le plus haut mondial, sans refus), leader cyber défensif, 47 % de tokens en moins sur les coding agents. **Réservé aux composants sécurité-critiques et aux audits** :
  - `gate.ts` (détection bash déguisée, résistance au contournement)
  - `server.ts` + invariants anti-fuite du dashboard (grading serveur, réponse jamais envoyée avant réponse, Origin, loopback)
  - `builder.ts` (sécurité du spawn, texte d'étape → args, injection)
  - **Audit adversarial de fin de phase** : « essaie de contourner le gate / faire fuiter une réponse / casser les invariants » (phases 1→4)

## 3. Placement herdr-app + procédure hc

**Règle utilisateur : UN SEUL onglet pour tout le build ; tous les sous-agents en PANES dedans (jamais de nouveaux onglets).**

```sh
herdr-app ls                                          # note l'ID de l'espace actif → SP
herdr-app do tab.new --name "pi-learn-build" --space $SP   # → note l'ID du tab → TB
```

**Lancement type** (les labels herdr.* placent l'agent en pane dans l'onglet) :

```sh
hc run --bg --name <phase>-<tâche> \
  --cwd ~/Documents/Projects/Pi/Plugins/pi-learn-build \
  --label herdr.space=$SP --label herdr.tab=$TB \
  pi --provider mistral --model deepseek-v4-1-flash-1017 --thinking max \
  "Lis la tâche dans tasks/<fichier>.md et exécute-la en autonomie. Rapporte via hc send \$HC_TERMINAL_ID à la fin."
```

**Procédure par sous-agent** :
1. Écris la tâche dans `tasks/<fichier>.md`.
2. Lance-le, puis **vérifie** : `hc get <t>` → si `first_message.sent` ≠ true → `hc send <t> "Lis la tâche dans tasks/<fichier>.md …"` (bug connu : le message de lancement peut être perdu).
3. Attends avec `hc wait <t>` (le timeout est un check-in, pas un échec — relance `hc wait`).
4. Consomme le résultat (fichier sur disque + `hc read`), intègre, vérifie.
5. **KILL IMMÉDIAT** : `hc kill <t> && hc rm <t>` — dès que le résultat est consommé, sans exception. Les builders éventuels aussi.
6. Fin de phase : `hc ls` → vérifie **zéro terminal orphelin** de ton cru.

## 4. Déroulé (référence : doc/10 — critères d'acceptation complets dedans)

| Phase | Tâches (→ modèle) | Porte de sortie (résumé doc/10) |
|---|---|---|
| **0 — Skill seul** | Porter `skills/learn-build/` depuis un clone de vibe-wise dans /tmp (→ WORKHORSE). | `/skill:learn-build` : onboarding complet, `.vibe-wise/` créé, checkpoints en chat, recap ≤ 3 lignes. |
| **1 — Question + gate + restore** | `state.ts` + tests (→ WORKHORSE) · `question.ts` + restore + `session_start`/compaction (→ WORKHORSE) · **`gate.ts` (→ SECURITY)** · **audit adversarial du gate (→ SECURITY)**. Parallélisables en panes. | Write sans checkpoint → bloqué avec raison ; budget 10 ; restart → approbation perdue ; `state.test.ts` vert ; TUI+print+rpc OK. |
| **2 — Dial** | `dial.ts`, `levels.json`, `/learnbuild level\|ship\|pause\|resume` (→ WORKHORSE) · `gate.test.ts` (→ WORKHORSE) · **audit contournement niveaux (→ SECURITY)**. | `level 3` → deny ; `ship 5 test fix` → permis puis re-armé ; tests verts. |
| **3 — Dashboard + widget + SM-2** | Port `store.js` → `deck.ts` + tests (→ WORKHORSE, clone learn-with-claude) · `widget.ts` (→ WORKHORSE) · **`server.ts` + `dashboard.html` + invariants anti-fuite (→ SECURITY)** · **audit anti-leak (→ SECURITY)** · skill review (→ WORKHORSE). | Leçon visible live ; carte ratée due à 10 min ; widget TUI + no-op print/json ; **kill navigateur en milieu de leçon → le build continue**. |
| **4 — Proactif + builder** | `capture.ts` + `concepts.json` (→ WORKHORSE) · **`builder.ts` (hc → subagent → inline) + `lb-builder.md` (→ SECURITY, le plus délicat : lire doc/07 et examples/subagent/index.ts)** · **audit spawn/injection (→ SECURITY)**. | 2 sessions/2 projets → même deck ; missed dashboard → 1 phrase au run suivant, zéro interruption ; builder hc avec pane + cleanup OK ; `deck.test.ts` vert. |
| **5 — Hors-dev** | `domain-lexicon.md`, champ `Domain`, `domain-map.md` (→ WORKHORSE) + session test (toi). | Session « écrire une nouvelle » sans vocabulaire dev imposé. |
| **Release v0.1** | Tests de portabilité doc/08 (toi) · **réconciliation doc↔code (→ WORKHORSE, puis relecture toi)** · **audit de sécurité final complet (→ SECURITY)** · `pi install` local sans warning. | doc/10 §Release complet ; `hc ls` = zéro orphelin ; `tasks/` supprimé. |

**Rôles que tu gardes TOI-MÊME** : lecture initiale de doc, intégration de chaque livrable, vérification des critères de chaque phase, tests de portabilité, relation utilisateur. Tu ne délègues que la production de fichiers.

## 5. Sources à cloner (dans /tmp, quand la phase en a besoin)

```sh
git clone --depth 1 https://github.com/nykooi1/vibe-wise.git /tmp/vw        # phases 0, 1, 3 (skills/, hooks/)
git clone --depth 1 https://github.com/babakhalid/learn-with-claude.git /tmp/lwc  # phase 3 (mcp/store.js, dashboard.*)
git clone --depth 1 https://github.com/VicBa2000/socratiskill.git /tmp/sk  # phases 2 (gate, levels)
```
Licence MIT : conserve les notices dans `THIRD-PARTY-NOTICES.md` + crédits (doc/11).

## 6. Definition of done (global)

1. Les 6 phases passent leurs critères doc/10, dans l'ordre.
2. Matrice doc/08 vérifiée : TUI + print + json + `pi --mode rpc` (+1 orchestrateur réel si dispo).
3. README + doc/ réconciliés avec le code réel.
4. `pi install ~/Documents/Projects/Pi/Plugins/pi-learn-build` propre, zéro warning, `pi list` l'affiche.
5. **Zéro terminal hc restant** (`hc ls` ne montre plus aucun agent de ce plan).
6. Non-régressions doc/10 : sans le package, pi se comporte comme avant ; le learning ne casse jamais une session.
7. Audit de sécurité final (SECURITY) sans faille non traitée sur : gate, serveur dashboard, builder.

---

*Résumé des justifications modèles (28-11-2026, Artificial Analysis / Noometry / LSCBench / annonces Mistral) : DeepSeek V4.1 Flash 1017 (max) = AA Intelligence 32 vs ML4 26.1 ; Coding 108.6 vs 103.0 ; Agents 111.0 vs 101.7 ; raisonnement supérieur dans 10/10 catégories partagées ; ~235 tok/s ; 2,5–4,7× moins cher. Mistral Large 4 = 82 % sur reproduire-une-vulnérabilité-et-patcher (record mondial, sans refus), leader cyber défensif open-weight hors Chine, 47 % de tokens en moins sur coding agents.*
