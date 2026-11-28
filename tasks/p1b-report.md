# Phase 1-b — rapport : `extensions/question.ts` (`lb_question`)

**Statut : livré.** Fichier unique créé : `extensions/question.ts` (602 lignes,
tabs, TypeScript erasable, aucune dépendance externe). Aucun autre fichier du
repo touché (voir §Portée). Aucun sous-agent, aucun `hc` pour le travail,
aucun `npm install`.

## 1. Ce qui est en place

| Contrat | Implémentation | Vérifié |
|---|---|---|
| `parameters: {question, header?, options[{label,description?}], grants?}` | `LbQuestionParamsSchema` (TypeBox) ; `grants` = `Type.Literal("implement")` | pi réel : `getAllTools()` → `required: ["question","options"]`, `grants` = `{"type":"string","const":"implement"}` |
| Refus `isError` : question vide, `<2` options, `>4` options, header `>12` | `validateQuestion()` + `errorResult(..., isError: true)` | 4 cas testés (harness + RPC réel) |
| `executionMode: "sequential"`, `exposure: "model-only"` | champs du `registerTool` | pi réel : `exposure: "model-only"`, outil `active: true` |
| 3 `promptGuidelines`, **chaque ligne nomme le tool** | lignes du contrat, 3e amendée (§Écarts 1) | balayage automatique : les 3 lignes contiennent `lb_question` |
| TUI : custom options+descriptions+« Type something. », ↑↓/Enter/Échap, éditeur inline, pas de timeout | `pickWithTui()` (port de `examples/extensions/question.ts`) | harness : navigation, sélection, réponse tapée, Échap éditeur ≠ Échap annulation, rendu (question, header, descriptions, hint) |
| TUI : `custom()` indisponible → `ctx.ui.select(title, labels)` → sinon texte | `askInTui()` (tri-state : `undefined` = indisponible, sentinelle `{kind:"cancelled"}` = Échap) | harness : select de repli, annulation, throw sync et rejet async |
| RPC : `select(title, options)` avec `label — description`, timeout 15 min | `askInRpc()` + `RPC_DIALOG_TIMEOUT_MS` exporté | **pi réel, protocole RPC** : `extension_ui_request` reçu avec `title: "Design — Which approach fits?"`, options `"Confirm and continue — Save the design decision"`, `timeout: 900000` |
| RPC : `undefined` → texte « The user did not answer the picker… » | `noAnswerResult()` | RPC réel (réponse `cancelled: true`) + harness |
| print/json : jamais de dialog, texte immédiat avec options numérotées, `details` porte la question | `headlessResult()` ; branche `!ctx.hasUI \|\| mode ∉ {tui,rpc}` | harness : `select`/`custom` jamais appelés, texte exact, `answer: null` |
| Résultat normal | `User selected: <n>. <label>` / `User wrote: <text>` ; `details = {question, header?, options, answer, wasCustom, grantedImplement}` | harness + RPC réel |
| Annulation | `User cancelled the picker.`, `answer: null`, `grantedImplement: false` | harness |
| `grantedImplement` (D11) | `true` **seulement** si `grants === "implement"` ET une option listée a été choisie | harness (custom/annulation/timeout ⇒ false) + RPC réel |
| `renderCall` / `renderResult` | header+question+labels numérotés ; ✓ + réponse, « Cancelled » en warning, `(wrote)` pour le texte libre, erreur en rouge | harness : 8 rendus, aucun throw, args vides tolérés |
| Interface exportée | `export interface LbQuestionDetails`, `export function registerQuestionTool(pi)`, `export const RPC_DIALOG_TIMEOUT_MS` | `extensions/index.ts` (écrit par un autre agent) importe exactement ces deux symboles : compatible (`details.grantedImplement && details.answer != null` → `approveStep()`) |

## 2. Preuves de vérification

1. **Harness comportemental à stubs** (`/tmp/lbquestion-harness`, jetable, hors
   repo) : stubs de `@earendil-works/pi-tui` (Editor/Key/matchesKey/Text/
   visibleWidth/wrapTextWithAnsi) et de `typebox`, puis exécution du **vrai**
   `tool.execute` de tous les modes.
   - `harness.mjs` : **133 assertions, 0 échec** (4 modes, refus, replis,
     annulations, approbation, rendus).
   - `extra.mjs` : 4 assertions supplémentaires (rejet **async** de `custom()`,
     rejet async de `select()`, mode UI inconnu sans dialog, 1 seule option).
2. **Chargement pi réel** (binaire pi 1.7.0, `--mode rpc --no-session -e`,
   `PI_CODING_AGENT_DIR=/tmp/lbq-agent`) : le module est chargé par jiti, les
   imports hébergés (`pi-tui`) résolvent, le schéma est accepté, l'outil est
   enregistré, actif, model-only, avec ses 3 guidelines.
3. **Dialog RPC réel** via une extension-commande jetable (`/tmp/lbq-cmd.ts`) et
   un client JSONL (`/tmp/lbq-rpc-client.mjs`) : 4 scénarios (réponse avec
   description, écho label seul → mappé, annulation → texte de repli, header
   trop long → `isError`). `blockedKind` n'apparaît pas sur le fil en 1.7.0
   (normal : hint de statut agent-side).
4. **Relecture à froid** du fichier livré (602 lignes) + `Bun.Transpiler`
   (parse TS OK) : imports en `import type` pour `ExtensionAPI`/
   `ExtensionContext`, aucune syntaxe non-erasable, aucun `enum`/`namespace`.

Non testé ici : le picker dans un **vrai terminal** (pas de TTY dans cette
session) — à couvrir par le test de portabilité doc/08 §2 à la release
(navigation, Échap, éditeur inline, widget).

## 3. Écarts / décisions d'interprétation

1. **Guideline 3** : le contrat la donne sans nom d'outil (« Set grants:
   "implement" when asking… ») tout en exigeant que *chaque ligne nomme le
   tool* (doc pi, section Custom Tools). J'ai ajouté `on lb_question` :
   `Set grants: "implement" on lb_question when asking an Implementation
   checkpoint, …`. Contenu et intention inchangés.
2. **Ajout au contrat** : `export const RPC_DIALOG_TIMEOUT_MS = 15 * 60 * 1000`
   (le contrat demande la constante exportée ; la valeur vient de D14).
3. **`custom()` undefined vs Échap** : le contrat veut (a) « Échap annule » et
   (b) « retour undefined inattendu → fallback `select` ». Comme pi renvoie
   `undefined` dans les deux cas, l'annulation explicite passe par une
   **sentinelle** `{kind:"cancelled"}` : `undefined` = composant indisponible →
   `select` (sans timeout) ; Échap = annulation réelle. Un `select` qui lève →
   texte de repli ; un `select` annulé → « User cancelled the picker. ».
4. **`grantedImplement` = option listée uniquement** : une réponse **tapée**
   (« Type something. » / texte libre RPC) ne vaut **pas** approbation, même
   avec `grants: "implement"`, même si le texte ressemble à « Implement this
   step ». Conservateur côté gate : aucune écriture débloquée par du texte
   libre. Une annulation, un timeout et le repli texte n'accordent rien
   non plus.
5. **Validation dans `execute()`, pas dans le schéma** : pas de
   `minItems`/`maxItems`/`maxLength` — pi-schema rejetterait avant nous avec un
   message générique. Les bornes restent décrites dans le schéma (2–4 options,
   header ≤ 12) et le refus est le nôtre (`isError`, message actionnable).
6. **Options RPC** : descriptions repliées **par option** (`label — description`
   ; une option sans description reste son label). Le retour est mappé sur la
   chaîne complète **ou** sur le label seul (certains clients n'affichent que
   des strings et peuvent renvoyer le label) ; sinon c'est une réponse libre.
7. **Texte headless** : le contrat le donne en une ligne ; je le rends en lignes
   (instruction, `Question: …`, `Options:`, `1. label — description`). Même
   contenu, plus lisible pour le modèle ; le texte RPC de repli est, lui,
   **exactement** la phrase du contrat.
8. **`blockedKind`** passé à `select` (`permission` si `grants: "implement"`,
   sinon `question`) : hint de statut « bloqué en attente d'un humain ». Sans
   effet sur le protocole RPC 1.7.0 (vérifié), sans effet en print/json.
9. **Middle dot / header TUI** : le composant affiche le header comme barre de
   titre (`─── Design ───`) ; `renderCall` garde le pattern amont (labels
   numérotés + « Type something. »), `renderResult` ajoute
   `(implementation approved)` quand l'approbation est réelle.
10. **doc/02 §tableau** décrit TUI comme « `ui.select` puis composant custom » ;
    la tâche (plus spécifique, et pattern amont) demande custom **d'abord**,
    `select` en repli : c'est la tâche qui fait foi ici. À réconcilier dans
    doc/02 à la passe doc ↔ code de la release.
11. `ui.select` TUI de repli reçoit **les labels seuls**, comme spécifié (les
    descriptions ne sont visibles que dans le composant custom).

## 4. Portée / état du repo (concurrence d'agents)

- Créé par cette tâche : `extensions/question.ts` + ce rapport. Rien d'autre.
- Vers 11:54, `package.json` était **invalide** (clé `"pi": {` dupliquée,
  ajout `pi.extensions`) — édition d'un autre agent en cours, pas la mienne ; il
  est redevenu **JSON valide** depuis. À vérifier avant release (`pi install`,
  aucun warning).
- `extensions/index.ts`, `state.ts`, `restore.ts`, `config.ts`, `gate.ts` et
  `tests/` sont apparus pendant la tâche (autres workhorses). `index.ts` importe
  `{ registerQuestionTool, type LbQuestionDetails }` : **compatible**, et son
  handler `tool_result` lit `details.grantedImplement` + `details.answer != null`
  → `approveStep()`, ce que ce module fournit exactement.
- Reproductibilité des preuves : `/tmp/lbquestion-harness/` (harnais + stubs),
  `/tmp/lbq-ext.ts`, `/tmp/lbq-cmd.ts`, `/tmp/lbq-rpc-client.mjs`,
  `/tmp/lbq-tool-check.json`, `/tmp/lbq-cmd-result.json`,
  `/tmp/lbq-ui-requests.json`. Jetables, hors repo, non commités (contrainte :
  un seul fichier livrable).

## 5. Reste à faire (hors périmètre 1-b)

- Test terminal réel du picker (doc/08 §2) + un parcours RPC complet avec le
  package installé (gate + restore actifs : `gate.ts` a été livré par la phase
  1-c pendant cette tâche, `index.ts` le charge).
- Réconciliation doc/02 (ordre select/custom) et doc/02/08 sur la formulation du
  repli headless.
