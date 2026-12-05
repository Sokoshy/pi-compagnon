# pi-compagnon

> **You build. AI writes.** — Apprends le développement en construisant une vraie app.
> L'IA écrit le code ; toi tu conçois, tu décides et tu valides. Jamais l'inverse.

> **Statut : v0.1 implémentée** — toutes les phases livrées (skill, extension, dashboard, builder,
> domaines hors-dev), 192 tests verts, E2E réels. Documentation : [`doc/`](doc/) ·
> Phases : [`doc/10-PHASES-ET-CRITERES.md`](doc/10-PHASES-ET-CRITERES.md) ·
> [English README](README.md)
---

## Pourquoi

Remplace `pi-horka-mentor` dont les limites étaient : dépendance dure à Context7, quiz qui interrompent le LLM (au lieu d'une notification), pas de dashboard de progrès, un mode où c'est l'humain qui code, pas de mémoire de ce qui a été vu/validé, pas proactif.

`pi-compagnon` apprend **dans les deux sens** : tu apprends à concevoir (l'IA te demande *ton* approche avant chaque décision), et tu comprends le code qu'elle écrit (leçons + walkthrough du diff). Le build n'est jamais ralenti par l'apprentissage : l'apprentissage vit **en parallèle**, dans le dashboard.

## Ce que ça fait

- **Checkpoints** (issus de vibe-wise) : Build (ton approche d'abord) → Design (tu confirmes) → Implementation (tu autorises) → rapport d'implémentation (tu valides).
- **Builder à 3 niveaux** : terminal `hc` (défaut), subagent pi bundlé (fallback), agent principal (dernier recours). Même contrat : étape validée → code → diff → validation.
- **Dial d'autonomie 0–5** (issu de socratiskill) : défaut **1** = « l'IA build, je valide » ; jusqu'à **5** = « je code tout ».
- **Gate mécanique optionnel** (issu de socratiskill) : bloque les edits tant qu'un checkpoint n'est pas validé. Échappatoire : `ship`.
- **Dashboard web local** (issu de learn-with-claude) : leçons, quiz, flashcards SM-2, progrès — sur `http://127.0.0.1:4747`. La session **n'attend jamais** une réponse de quiz.
- **Deck SM-2 global** cross-projets (`~/.compagnon/pi/deck.json`) + niveaux de concepts dérivés (`concepts.json`).
- **Proactif** : capture tout seul ce que tu as vu/validé/raté (hook `turn_end`) — jamais besoin de le déclencher.
- **Portable** : marche partout où `pi --mode rpc` marche (T3 Code, Paseo, PandaCode, MonoCode…) et dans tous les modes pi (TUI, print, json, rpc). herdr-app/hc = confort uniquement, jamais une dépendance.

**Hors-dev aussi** : le champ `Domain` de `profile.md` (défaut `software development`) active le
[lexique de domaine](reference/domain-lexicon.md) — écrire une nouvelle, composer, designer un jeu
de société : mêmes checkpoints, mêmes cartes SM-2, dans TES mots, jamais du vocabulaire dev imposé.

## Installation

```bash
pi install git:github.com/Sokoshy/pi-compagnon

# Développement (chemin local) :
pi install ~/Documents/Projects/Pi/Plugins/pi-compagnon
```

Aucune dépendance externe requise (pas de Python, pas de Context7, pas de MCP). Le lookup de docs est optionnel.

## Démarrage rapide

```text
/compagnon learn
> Ajoute un système de login à mon app
```

La première fois : onboarding (une question à la fois). Ensuite l'IA demande **ton** approche avant de proposer quoi que ce soit. Chaque session est restaurée automatiquement (pas de ré-onboarding).

## Comment marche une session

1. **Onboarding** (1× par projet) → état dans `.compagnon/`
2. **✦ Build checkpoint** → l'IA demande ton approche et attend
3. **✦ Design checkpoint** → design + trade-offs → `Confirm and continue` / `Discuss`
4. **✦ Implementation checkpoint** → `Implement this step` → **le builder écrit le code**
5. **Rapport d'implémentation** → quoi/pourquoi/tests → tu valides
6. **En parallèle, jamais bloquant** : leçons + flashcards dans le dashboard, capture proactive, quiz en attente dans le widget TUI (jamais une interruption du LLM)

Détail complet : [`doc/01-PARCOURS-SESSION.md`](doc/01-PARCOURS-SESSION.md)

## Commandes

| Commande | Effet |
|---|---|
| `/compagnon learn [sujet]` | Active/reprend le mode apprentissage (onboarding si besoin) |
| `/compagnon pause` | Pause (`Learning mode: paused`, plus de checkpoints) |
| `/compagnon resume` | Reprend |
| `/compagnon status` | Niveau, gate, mode, cartes dues, leçon en cours, URL dashboard |
| `/compagnon reset` | Reset des notes (preview → confirmation → backup) |
| `/compagnon level <0-5>` | Règle le dial d'autonomie (voir table ci-dessous) |
| `/compagnon ship [min] <raison>` | Désarme le gate N minutes (défaut 10), jamais questionné |
| `/compagnon gate on\|off` | Gate mécanique sur les edits (défaut : off) |
| `/compagnon mode sidecar\|inline\|light\|off` | Où vit l'apprentissage (défaut : sidecar = dashboard) |
| `/compagnon dashboard` | Démarre le serveur si besoin, affiche l'URL (sans navigateur) |
| `/compagnon dashboard open` | Affiche l'URL et l'ouvre dans le navigateur système (si UI dispo) |
| `/compagnon dashboard auto-open on\|off` | Persiste `dashboard.autoOpen` dans `config.json` (auto-open au lancement) |
| `/compagnon builder auto\|hc\|subagent` | Force l'adaptateur builder pour la session (défaut : auto = hc si dispo ; persisté globalement). Précédence : cette commande > ligne `Builder:` du `.compagnon/profile.md` du projet > `config.json` global |
| `/skill:compagnon` | Invocation directe du skill (sans la commande extension) |

## Le dial (niveaux d'autonomie)

| Niveau | Qui écrit | |
|---|---|---|
| 0 | — | Mode apprentissage désactivé |
| **1** | **L'IA écrit tout, tu valides** | **Défaut** |
| 2 | L'IA écrit tout, + quelques trous marqués `À COMPLÉTER` pour toi | |
| 3 | L'IA écrit squelettes/signatures, **tu remplis les corps** | |
| 4 | Tu écris presque tout, l'IA fournit hints et exemples courts | |
| 5 | Tu écris tout, l'IA ne code rien | Philosophie « chiron » |

## Le builder (3 niveaux, même contrat : étape validée → code → diff → tu valides)

| Niveau | Quand | Comment |
|---|---|---|
| 1. **Terminal hc** | `hc` dispo | `hc run --bg --name compagnon-builder-<pid>-N pi -na --agent-dir <tmp> "<étape>"` → `hc wait` + `hc read --json` → `git diff` → validation. Pane Herdr si Herdr tourne, sinon CLI. Un watchdog de démarrage remet l'étape en pending dès que le child imprime une erreur provider (quelques secondes), et jamais au-delà de 90 s sans tour, au lieu d'attendre 15 min. |
| 2. **Subagent pi bundlé** | hc indispo | Spawn interne `pi --mode json -p --no-session -na --agent-dir <tmp> --append-system-prompt <compagnon-builder>` → process pi isolé → diff → validation. |
| 3. **Agent principal** | Aucun spawn possible | Il code inline (équivalent au niveau 1 du dial). |

Override par projet : une ligne `Builder: auto|hc|subagent|external <nom>` dans `.compagnon/profile.md` (ex. `Builder: external t3code`). `external` désactive le builder interne pour ce projet — une approbation **grant** le budget d'écriture à l'agent principal, et le message de restore injecte l'instruction + le prompt builder embarqué pour que le LLM délègue chaque étape approuvée à un sous-agent orchestré par l'outil nommé (T3 Code `delegate_task`, …). Le builder hérite aussi du provider/modèle **vivant** de la session (suivi à chaque `model_select`), échoue vite avant tout spawn si le provider n'a pas de credentials, et passe les clés API sourcées en env au child via un `--agent-dir` jetable. Voir `doc/07-BUILDER.md`.

## Dashboard

`http://127.0.0.1:4747` (balayage de ports si occupé), servi par l'extension, bind loopback uniquement.
Onglets : **Live** (leçon en cours) · **Review** (cartes dues) · **Quiz** · **Lessons** · **Progress** (streak, topics weakest-first, force mémoire).
Le serveur démarre automatiquement au lancement de la session (sauf mode off) ; le navigateur ne s'ouvre qu'avec `dashboard.autoOpen` (défaut **false**, 1×/session, TUI uniquement) ou manuellement via `/compagnon dashboard open` + lien permanent dans le widget TUI. Réponses du dashboard : notées côté serveur, rapportées au tour suivant en une ligne (« Missed: … → clarifie en UNE phrase »). **La session n'attend jamais une réponse de quiz.**

## État & mémoire

| Où | Quoi |
|---|---|
| `<projet>/.compagnon/` | `profile.md`, `progress.md` (décisions + pending), `project-map.md`, `backups/` — **partagé**, même apprenant |
| `~/.compagnon/pi/` | `learner.md` (profil apprenant **global**, réutilisé cross-projets), `deck.json` (deck SM-2 **global** cross-projets), `concepts.json` (niveaux dérivés), `config.json` |

L'état global est par harnais (`pi/` ici, `opencode/` pour le jumeau OpenCode) : deux harnais ne se
marchent jamais dessus. Au premier démarrage, `config.json`/`deck.json`/`concepts.json` migrent une
seule fois depuis l'ancien `~/.compagnon/` (laissé intact, marqué `.migrated-pi`) ; le `.compagnon/`
du projet reste partagé. Le `learner.md` global (expérience, objectif global, préférences) est
réutilisé par tous les projets ; le `profile.md` projet reste local et surcharge ces préférences
par projet.

## Portabilité

Cible : **« marche partout où `pi --mode rpc` marche »** — T3 Code, Paseo, PandaCode et MonoCode ont pi en provider natif (RPC). Le dashboard web = surface universelle (n'importe quel navigateur). En mode sans UI : dialogs via protocole JSON (RPC) ou questions texte avec options numérotées (print/json). Jamais de parsing d'écran, jamais de blocage sans UI. Détail : [`doc/08-PORTABILITE.md`](doc/08-PORTABILITE.md)

## Configuration (`~/.compagnon/pi/config.json`)

```jsonc
{
  "level": 1,               // dial 0-5
  "gate": "off",             // "on" | "off"
  "mode": "sidecar",         // sidecar | inline | light | off
  "builder": "auto",         // auto | hc | subagent
  "dashboard": { "autoOpen": false, "port": 4747 } // auto-open navigateur au lancement (défaut false)
}
```

## Documentation

| Fichier | Contenu |
|---|---|
| [`doc/00-VISION.md`](doc/00-VISION.md) | Problème, objectifs, non-objectifs, principes |
| [`doc/01-PARCOURS-SESSION.md`](doc/01-PARCOURS-SESSION.md) | Déroulé A→Z d'une session, exemples de dialogue |
| [`doc/02-CHECKPOINTS.md`](doc/02-CHECKPOINTS.md) | Spécification des checkpoints + tool `compagnon_question` |
| [`doc/03-ETAT-APPRENANT.md`](doc/03-ETAT-APPRENANT.md) | `.compagnon/`, discovery, restore, reset, onboarding |
| [`doc/04-COMMANDES.md`](doc/04-COMMANDES.md) | Référence complète des commandes |
| [`doc/05-DIAL-ET-GATE.md`](doc/05-DIAL-ET-GATE.md) | Niveaux 0–5, gate, exemptions, budget, `ship` |
| [`doc/06-DASHBOARD-ET-SM2.md`](doc/06-DASHBOARD-ET-SM2.md) | Serveur, onglets, SM-2, deck, `concepts.json` |
| [`doc/07-BUILDER.md`](doc/07-BUILDER.md) | Les 3 niveaux du builder, contrats, cleanup |
| [`doc/08-PORTABILITE.md`](doc/08-PORTABILITE.md) | Modes pi, matrice capacités, orchestrateurs, règles |
| [`doc/09-ARCHITECTURE.md`](doc/09-ARCHITECTURE.md) | Arborescence, fichiers, tools, events, tests |
| [`doc/10-PHASES-ET-CRITERES.md`](doc/10-PHASES-ET-CRITERES.md) | Phases 0→5, critères d'acceptation, réconciliation doc↔code |
| [`doc/11-SOURCES-ET-CREDITS.md`](doc/11-SOURCES-ET-CREDITS.md) | Sources du mix, licences, rejetés et pourquoi |

## Crédits & licences

Mix de trois projets MIT, adaptés pour pi : **[vibe-wise](https://github.com/nykooi1/vibe-wise)** (checkpoints, pédagogie, état) · **[socratiskill](https://github.com/VicBa2000/socratiskill)** (dial, gate) · **[learn-with-claude](https://github.com/babakhalid/learn-with-claude)** (dashboard, SM-2, apprentissage parallèle). Patterns : [pi-teach](https://github.com/joshrnoll/pi-teach) (serveur web in-process), exemple `subagent` de pi (spawn). Voir [`doc/11-SOURCES-ET-CREDITS.md`](doc/11-SOURCES-ET-CREDITS.md).

License : MIT (notices des sources conservées).
