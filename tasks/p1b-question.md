# Phase 1-b — `extensions/question.ts` : le tool `lb_question`

Tu es le WORKHORSE de l'implémentation de **pi-learn-build**. Cette tâche
produit le module glue `extensions/question.ts` qui enregistre le tool
`lb_question` (picker de checkpoints + onboarding), utilisable dans TOUS les
modes pi (TUI, RPC, print, json) avec fallback texte — jamais de blocage sans
UI, jamais de parsing d'écran.

## Contrat à lire AVANT d'écrire

1. `doc/02-CHECKPOINTS.md` en entier — spec exacte de `lb_question` (§Tool).
2. `doc/08-PORTABILITE.md` en entier (matrice capacités × modes, règles de
   code — la ligne `lb_question` du tableau est TA spec).
3. `doc/09-ARCHITECTURE.md` (tools : exposure/executionMode).
4. `tasks/decisions.md` D11 (paramètre `grants`), D14 (timeouts RPC).
5. Docs pi (LIS-LES, elles font foi) :
   `/home/sokoslay/.local/share/mise/installs/pi/1.7.0/pi/docs/extensions.md`
   — sections Custom Tools, Tool Exposure, Custom UI (Dialogs, Widgets),
   Mode Behavior, Error Handling.
6. Pattern à adapter : `/home/sokoslay/.local/share/mise/installs/pi/1.7.0/pi/examples/extensions/question.ts`
   (composant custom TUI options + descriptions + « Type something. »).

## API pi à utiliser (extraite de la doc — vérifie-la)

- `pi.registerTool({ name, label, description, parameters, executionMode,
  exposure, promptSnippet, promptGuidelines, async execute(...), renderCall,
  renderResult })`.
- Paramètres : TypeBox (`import { Type } from "typebox"`). Un enum string →
  `Type.Optional(Type.Literal("implement"))` ou `StringEnum` de
  `@earendil-works/pi-ai`.
- `execute(toolCallId, params, signal, onUpdate, ctx)` :
  - `ctx.mode` : `"tui" | "rpc" | "json" | "print"` ; `ctx.hasUI` : true en
    TUI et RPC, false en print/json.
  - Retour : `{ content: [{ type: "text", text }], details: {...} }` ;
    erreur → `isError: true` (ou throw, mais préfère isError pour les
    refus de validation).
- Dialogs : `const choice = await ctx.ui.select(title, options)` — options =
  array de strings, retourne la string choisie ou undefined (annulation /
  timeout). Option `{ timeout: ms }` supportée.
- TUI custom : `await ctx.ui.custom((tui, theme, keybindings, done) => ({
  render(width) { return string[] }, handleInput(data), invalidate() }))` —
  retourne la valeur passée à `done()`, ou undefined si annulé. En RPC,
  `custom()` renvoie undefined (d'où le guard).
- Rendu TUI : `renderCall(args, theme, context)` / `renderResult(result,
  options, theme, context)` avec `new Text(text, 0, 0)` de
  `@earendil-works/pi-tui`.

## Spec du tool (doc/02 §Tool `lb_question`)

```ts
parameters: {
  question: string,        // UNE question
  header?: string,          // ≤ 12 caractères (ex. "Design")
  options: { label: string; description?: string }[],  // 2–4
  grants?: "implement",    // D11 : marque un checkpoint d'implémentation
}
```

Règles :
- L'outil **refuse** (isError, message clair) : plus de 4 options, moins de
  2 options, header > 12 caractères, question vide.
- `executionMode: "sequential"`, `exposure: "model-only"`.
- `promptGuidelines` (chaque ligne NOMME le tool) :
  - « Use lb_question only for Design or Implementation confirmations and
    onboarding choices; open reasoning questions go in chat as free text. »
  - « Write the checkpoint summary in chat before calling lb_question; the
    picker shows only the question and its options. »
  - « Set grants: "implement" when asking an Implementation checkpoint, so
    the user's approval unlocks the write budget. »

### Comportement par mode (doc/02 §tableau + doc/08)

- **TUI** (`ctx.mode === "tui"`) : composant custom adapté de
  examples/extensions/question.ts — liste numérotée des options avec leurs
  descriptions sous le label, option finale « Type something. » (réponse
  libre, éditeur inline, Échap revient aux options), ↑↓ navigation, Enter
  sélectionne, Échap annule. PAS de timeout (l'humain est devant l'écran).
  Si `custom()` échoue/indisponible (retour undefined inattendu) → fallback
  `ctx.ui.select(title, labels)` ; si échec aussi → fallback texte.
- **RPC** (`ctx.mode === "rpc"`) : `ctx.ui.select(title, options)` — title =
  `[header — ]question` et, si des descriptions existent, chaque option =
  `label — description` (l'UI externe n'affiche que des strings ; D14 :
  timeout 15 min exporté en constante `RPC_DIALOG_TIMEOUT_MS`). Sur réponse →
  retour normal. Sur undefined (timeout/annulé) → résultat texte : « The user
  did not answer the picker. Ask the question in plain text with numbered
  options, then end your turn and wait for the explicit reply. »
- **print / json** (`ctx.hasUI === false`) : JAMAIS de dialog. Retour texte
  immédiat : « Ask this question in plain text with numbered options
  (1., 2., …), then END YOUR TURN and wait for the user's explicit reply.
  Question: <question> Options: 1. <label> — <description> … ». details
  portent la question pour le suivi.

### Résultat normal (l'utilisateur a répondu)

`content` : « User selected: <n>. <label> » (ou « User wrote: <text> »),
`details`: `{ question, header, options, answer, wasCustom, grantedImplement }`
— `grantedImplement` = true si params.grants === "implement" ET l'utilisateur
a choisi une option (l'approbation = réponse réelle de l'humain ; D11).
Annulation → « User cancelled the picker. » + details.answer = null
(une annulation n'est PAS une approbation).

### renderCall / renderResult (TUI uniquement)

Port du pattern question.ts : renderCall montre le header/question + labels
numérotés ; renderResult montre ✓ + réponse choisie (ou « Cancelled » en
warning).

## Interface exportée (l'entry index.ts l'utilisera — ne crée PAS index.ts)

```ts
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
export interface LbQuestionDetails { question: string; header?: string;
  options: string[]; answer: string | null; wasCustom?: boolean;
  grantedImplement: boolean }
export function registerQuestionTool(pi: ExtensionAPI): void;
```

## Contraintes

- Aucune dépendance externe (uniquement l'API pi mappée par l'hôte :
  `@earendil-works/pi-coding-agent`, `@earendil-works/pi-tui`, `typebox`).
- Zéro parsing d'écran/stderr ; zéro blocage sans UI (D14) ; guard
  `ctx.mode === "tui"` pour custom(), `ctx.hasUI` pour les dialogs.
- TypeScript erasable (pas d'enum/namespace) ; le fichier est chargé par jiti.
- Ne modifie RIEN en dehors de
  `/home/sokoslay/Documents/Projects/Pi/Plugins/pi-learn-build/extensions/question.ts`.
  Ne crée pas index.ts, ne touche ni doc/, ni skills/, ni tasks/.
- Pas de sous-agents, pas de hc, pas d'install npm.

## Auto-vérification

Relis chaque règle de doc/02 §Tool face à ton code. Vérifie mentalement les
4 modes (TUI/RPC/print/json) : chaque branche retourne un résultat, aucun
await infini sans UI. `node -e "0"` de syntaxe impossible pour un module
jiti — à la place, relis le fichier à froid et vérifie les imports
(spécialité pi : `ExtensionAPI` est un type — `import type`).

## Rapport

`hc send t22 "p1b: question.ts livré + <points clés> + <écarts>"`
(rapport long → `tasks/p1b-report.md` puis envoie le chemin).
