# 04 — Référence des commandes

> Spécification v0.1. Toutes les commandes sont enregistrées par l'extension (`pi.registerCommand("compagnon", …)`), disponibles dans **tous** les modes pi (TUI, print, json, rpc) et listées par `get_commands` en RPC. Autocomplétion des sous-commandes.

## `/compagnon learn [sujet]`
Active ou reprend le mode apprentissage. Si l'onboarding est incomplet → seulement les questions manquantes. Charge le skill `compagnon` et démarre/continue la tâche de build. **Relancer ne reset rien.**

## `/compagnon pause`
`Learning mode: paused` : plus de checkpoints, l'IA travaille en mode normal. Les notes et le deck continuent d'exister.

## `/compagnon resume`
Retour à `active`. Un checkpoint en attente au moment de la pause est re-présenté (pas validé).

## `/compagnon status`
Une ligne + détails : niveau du dial, gate on/off, mode, cartes dues (N), leçon en cours, étapes confirmées/en attente, ligne `dashboard: <url|not started> · auto-open on|off`, adaptateur builder actif.

## `/compagnon reset`
Reset des notes du projet (voir `03-ETAT-APPRENANT.md` §Reset) : preview → confirmation → backup → templates frais. Deck global et concepts **non** touchés.

## `/compagnon level <0-5>`
Règle le dial d'autonomie (voir `05-DIAL-ET-GATE.md`). Persisté dans `config.json` + annoncé dans le chat (`ctx.ui.notify` / texte). Le changement s'applique à la prochaine décision.

## `/compagnon ship [min] <raison>`
Désarme le gate `min` minutes (défaut 10). La **raison est obligatoire et jamais questionnée**. Re-armement automatique. Équivalent socratiskill « ship » ; usage type : hotfix, commandes bénignes (`grep foo > /tmp/out`).

## `/compagnon gate on|off`
Gate mécanique on/off (défaut **off**). Voir `05-DIAL-ET-GATE.md` pour ce qui est bloqué et les exemptions.

## `/compagnon mode sidecar|inline|light|off`
Où vit l'apprentissage (learn-with-claude) :
- **sidecar** (défaut) : leçons + quiz dans le dashboard ; chat réservé aux décisions.
- **inline** : quiz dans le chat via `compagnon_question`, notés par `compagnon_answer` (jours sans navigateur).
- **light** : 1 note + 1 question + 1–2 cartes par étape.
- **off** : apprentissage désactivé (checkpoints subsistent tant que level ≥ 1 ? non — off coupe aussi les checkpoints ; équivalent `level 0` côté enseignement).

## `/compagnon dashboard`
Démarre le serveur si besoin, puis affiche l'URL du dashboard (`ctx.ui.notify` + widget TUI). **N'ouvre pas le navigateur.**

> Au lancement (`session_start`), le serveur démarre automatiquement **uniquement si le compagnon est actif** (`config.mode !== "off"` ; off ⇔ level 0). En mode off : pas de serveur auto, mais `/compagnon dashboard` peut toujours le démarrer manuellement.

## `/compagnon dashboard open`
Démarre le serveur si besoin, affiche l'URL et l'ouvre dans le navigateur par défaut du système (`xdg-open` / `open` / `cmd start`) si une UI existe (TUI, ou RPC avec UI — le navigateur s'ouvre alors sur la machine hôte de pi) — indépendamment de `dashboard.autoOpen`. En print/json (headless, pas d'UI) : affiche seulement l'URL à copier.

## `/compagnon dashboard auto-open on|off`
Persiste `dashboard.autoOpen` dans `config.json` (même pattern que gate/mode/builder), notifié dans le chat. Auto-open au lancement : 1×/session, seulement si `autoOpen` est true + mode TUI + UI dispo + aucun onglet viewer actif (poll < 10 s).

## `/compagnon builder auto|hc|subagent`
Force l'adaptateur du builder pour la session (défaut : **auto** = hc si dispo, sinon subagent) et persiste dans la config globale. Précédence : cette commande (session) > ligne `Builder:` du `profile.md` du projet > `config.json` global. Voir `07-BUILDER.md`.

## `/comp …` (alias de `/compagnon`)

Alias exact de `/compagnon` : même handler, mêmes sous-commandes, enregistré sous un second nom (`pi.registerCommand("comp", …)` dans `extensions/index.ts`). Les deux noms sont listés par `get_commands` en RPC. Pourquoi : T3 Code masque du menu `/` toute commande d'extension **homonyme d'un skill** (`/compagnon` y est masqué par `/skill:compagnon`) ; `/comp` n'a pas de skill homonyme et reste visible. Voir `08-PORTABILITE.md`.
Invocation directe du skill (sans l'extension) — même effet que `/compagnon learn` en mode comportemental (checkpoints en chat). Utile pour tester le skill isolément (phase 0).

## En chat (sans commande)
- « skip / pause / juste ce fix » → respecté pour la tâche en cours.
- « plus/moins de checkpoints », « explique-moi X », « donne-moi des options » → préférences ajustées et consignées dans `profile.md`.
- Un quiz n'est **jamais** lancé par le LLM : il vit dans le dashboard (sidecar) ou via `compagnon_question` (inline, à une pause naturelle).
