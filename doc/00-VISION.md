# 00 — Vision

> Spécification v0.1 (contrat d'implémentation). Statut : **à implémenter**.

## Le problème

Avec un agent de code classique, l'humain ne construit pas sa compréhension : l'IA finit le projet, lui ne sait pas expliquer comment ni pourquoi. Les outils « pédagogiques » existants choisissent presque tous la solution inverse — **c'est l'humain qui code** — ce qui n'est pas le besoin visé.

Avec `pi-horka-mentor` (précédent de l'utilisateur) : dépendance dure à Context7, quiz qui interrompent le LLM, pas de dashboard, mode « l'humain code », pas de mémoire de ce qui a été vu/validé, pas proactif.

## L'utilisateur cible

Un développeur qui construit des projets réels avec pi et veut **comprendre en construisant**, sans écrire le code à la main : il possède les décisions de conception et la validation ; l'IA possède le clavier.

## Objectifs

1. **Concevoir** : pour chaque décision importante, l'IA demande l'approche de l'utilisateur **avant** d'en proposer une, et attend.
2. **Comprendre** : après chaque implémentation, un rapport explique quoi/pourquoi/comment, avec leçons ancrées dans le vrai code (walkthrough du diff).
3. **Sans friction** : l'apprentissage ne ralentit jamais le build — checkpoints uniquement aux décisions de design ; leçons, quiz et flashcards en parallèle, jamais bloquants.
4. **Mémoire honnête** : deck SM-2 global cross-projets ; niveaux de concepts **mesurés** (first-try, lapses, maturité), pas déclarés ; capture **proactive** de ce qui a été vu/validé.
5. **Aucune interruption de quiz** : cartes dues affichées widget/notification (TUI) ou lien dashboard — jamais le LLM qui coupe la tâche.
6. **Contrôle** : dial d'autonomie 0–5, gate optionnel, `ship`, pause/resume, reset sûr.
7. **Portabilité totale** : partout où pi tourne (TUI, print, json, `--mode rpc` → T3 Code, Paseo, PandaCode, MonoCode) ; herdr-app/hc = confort uniquement.

## Non-objectifs

- ❌ Faire coder l'humain par défaut (c'est le niveau 5 du dial, exceptionnel).
- ❌ Un wiki de connaissances manuel (remplacé par `concepts.json` dérivé du deck).
- ❌ Support d'autres harnais que pi (pas de port Claude Code/Codex ; pas de repo Agent Skills générique).
- ❌ Rex / ACP (pi 1.7.0 n'a pas ACP ; les orchestrateurs cibles utilisent le RPC de pi).
- ❌ Telemetry cloud, comptes, backend : tout est local (fichiers + serveur loopback).

## Principes directeurs (à respecter dans tout le code et les prompts)

1. **L'apprenant possède le design.** Les suggestions de l'IA ne sont jamais une étape automatique ; on ne « mène pas » l'utilisateur vers une solution cachée.
2. **Un checkpoint en attente n'est jamais une approbation.** Restart, compaction, « on continue ? » ≠ accord. Redémarrer ne valide rien.
3. **L'apprentissage vit dans le dashboard ; les décisions dans le chat.** La session n'attend jamais une réponse de quiz.
4. **Proactif, pas sollicité.** La capture (progrès, cartes, vu/validé) se fait sur les événements (`turn_end`), jamais à la demande de l'utilisateur.
5. **Jamais une dépendance dure.** Pas de Context7, pas de Python, pas de service externe. Dégradation gracieuse partout.
6. **Rien ne dépend de l'affichage.** herdr-app/hc = panes optionnels ; sans eux, tout fonctionne.
7. **Honnêteté des données.** Niveaux dérivés des preuves (first-try/lapses), réponses jamais fuitées avant d'être données, échecs rapportés tels quels.
