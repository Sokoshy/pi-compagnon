# 02 — Checkpoints

> Spécification v0.1. Sources : vibe-wise `behavior.md` (règles pédagogiques, portées telles quelles) + socratiskill (gate, cf. `05-DIAL-ET-GATE.md`).

## Les trois checkpoints + les rapports

| Type | Quand | Contenu | Autorise du code ? |
|---|---|---|---|
| **✦ Build checkpoint** | Avant chaque décision de conception | Question ouverte sur l'approche de l'utilisateur | Non |
| **✦ Design checkpoint** | Quand l'approche est claire | Résumé design + trade-offs + « Ajouts proposés » ; choix `Confirm and continue` / `Discuss` | Non — enregistre la décision |
| **✦ Implementation checkpoint** | Prêt à coder une étape précise | Changements prévus + scope + tests ; choix `Implement this step` / `Discuss` | **Oui — porte unique** |
| **✦ Implementation report** | Après implémentation | Quoi/où/comment/pourquoi + tests réels | — |
| **✦ System check** | Jalons | Relie les pièces du système | — |

Ce ne sont pas trois arrêts obligatoires : plusieurs Build peuvent mener à une seule confirmation ; quand le raisonnement suffit, le checkpoint d'implémentation confirme aussi le design (pas de Design séparé).

## Règles de comportement (portées de vibe-wise)

1. **Le raisonnement de l'utilisateur façonne la solution.** Pas de plan caché ; pas de guidage « un ingrédient manquant à la fois » avec notre propre design.
2. Les hésitations ≠ blocage : redemander d'expliquer, ne pas fournir la réponse. Proposer des options **seulement** si demandé ou coincé — puis rendre la décision.
3. Expliquer un concept laisse **ouverte** la question de design ; l'utilisateur applique le concept avant qu'on propose des solutions.
4. Callouts : `Concept` / `Why this matters` = explications (pas de question ni confirmation). Format : séparateur, titre gras, `✦ <Type> : <description>`, tableaux pour les comparaisons et ajouts proposés.
5. **Un checkpoint en attente n'est jamais une approbation.** Restart, compaction, « continue » ≠ accord. L'approbation d'implémentation est perdue au restart → le checkpoint est re-présenté.
6. Sauvegarder uniquement le scope réellement convenu ; distinguer requis / expliqué / démontré, et proposé / confirmé / implémenté.
7. Les questions de **raisonnement** vont en chat (texte libre) ; le picker ne sert **que** aux confirmations et à l'onboarding.
8. Écrire le résumé du checkpoint **dans le chat avant** le picker ; le picker ne montre que la question et les options.
9. Permissions du projet inchangées (« Project and tool permissions still apply ») ; un skip explicite (« code direct ») est respecté pour la tâche en cours.

## Tool `compagnon_question` (enregistré par l'extension, exposure `model-only`)

```ts
parameters: {
  question: string,                     // UNE question
  header?: string,                       // ≤ 12 caractères (ex. "Design")
  options: { label: string, description?: string }[],  // 2–4
}
```

Comportement par mode :

| Mode | Affichage |
|---|---|
| TUI | Composant custom options+descriptions (pattern `examples/extensions/question.ts`), fallback `ctx.ui.select()` |
| RPC (orchestrateur) | Dialog via le protocole JSON — l'UI externe affiche le picker |
| print / json (headless) | **Fallback texte** : « Pose la question en texte avec options numérotées, termine ton tour et attends la réponse explicite » |

Garde-fous : l'outil **refuse** plus de 4 options ; les questions ouvertes interdites (le prompt de l'outil l'énonce) ; timeout sur les dialogs (jamais de blocage infini sans UI).

## Pending decisions (survie)

- Une décision Design confirmée mais pas encore implémentée, ou un checkpoint posé sans réponse → section « Pending » de `progress.md` **au moment où on la pose**.
- Compaction : `session_before_compact` injecte des customInstructions (« préserver les décisions en attente ; un pending Implementation checkpoint n'est PAS une approbation ») + `session_compact` ré-injecte le message de restauration.
- Au restore : chercher les pending dans **tout** `progress.md` (un extrait initial ne prouve rien).
