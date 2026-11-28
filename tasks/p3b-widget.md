# Phase 3-b — `widget.ts` + `tests/widget.test.ts` + skill `learn-build-review`

Tu es le WORKHORSE de **pi-learn-build**. Trois livrables : le widget TUI
(progrès + cartes dues + URL dashboard), ses tests purs, et le skill de
review SM-2 en chat.

## Contrat à lire AVANT d'écrire

1. `doc/06-DASHBOARD-ET-SM2.md` §« Widget TUI » (placement `belowEditor`,
   lignes RPC-safe, rafraîchi sur `turn_end`, no-op silencieux hors TUI) et
   §« Rappel des cartes dues » + §« Review en chat ».
2. `doc/08-PORTABILITE.md` (matrice : widget TUI ✅ setWidget, print/json ➖
   no-op, RPC ◐ info via events/notify).
3. `doc/04-COMMANDES.md` §« mode » (inline = quiz dans le chat) et
   `/skill:learn-build` (l'invocation directe du skill).
4. Docs pi : `/home/sokoslay/.local/share/mise/installs/pi/1.7.0/pi/docs/
   extensions.md` §« Widgets, Status, and Footer » (`ctx.ui.setWidget(key,
   lines, { placement: "belowEditor" })`, `ctx.mode === "tui"` guard) ;
   exemple `examples/extensions/widget-placement.ts`.
5. `extensions/deck.ts` (livré par p3a — lis-le pour les types réels :
   dueCards, progress, liveLessons) et `extensions/config.ts` (LbConfig).

## Livrable 1 : `extensions/widget.ts`

```ts
export interface WidgetSnapshot {
  level: number; levelName: string;      // dial
  gateOn: boolean; shipped: boolean; budget: number;
  stepInfo?: string;                    // ex. "Sessions" ou "step 4" — optionnel
  dueCount: number; nextDueTag?: string; // cartes dues + prochain tag
  lessonTitle?: string;                 // leçon en cours (live)
  totalCards: number;
  dashboardUrl: string | null;          // http://127.0.0.1:<port> ou null si serveur pas démarré
}
export function statusWidgetLines(s: WidgetSnapshot): string[];
// 3 lignes max, strings simples (RPC-safe), modèle doc/06 :
// "learnbuild ▸ <stepInfo> · level <n> · gate <on|off>"
// "deck: <dueCount> due (next: <tag>) · lesson: <title> · progress: <n> cards"
// "dashboard: <url>"   (omis si null → 2 lignes)
// Dégradations gracieuses : champs absents → segments omis (pas de "undefined").

export function registerWidget(pi: ExtensionAPI): {
  refresh(snapshot: WidgetSnapshot): void;   // TUI: setWidget belowEditor ; autres modes: no-op silencieux
  clear(): void;
};
// La glue : refresh() garde TOUT dans un try/catch — le widget ne doit
// jamais crasher une session ; guard ctx… => le setWidget lui-même ne
// s'appelle QUE si ctx.mode === "tui" (capture le ctx au session_start ou
// passe-le à refresh — à toi de choisir le plus robuste ; en RPC,
// setWidget est déjà un fire-and-forget extension_ui_request : fais-le
// aussi en RPC (info via events), NO-OP uniquement en print/json.
```

## Livrable 2 : `tests/widget.test.ts` (`node --test`)

Tests PURS de `statusWidgetLines` (doc/08 §Tests : « widget.test.ts
statusWidgetLines purs (RPC-safe) ») : snapshot complet → 3 lignes
exactes ; dashboardUrl null → 2 lignes ; champs optionnels absents →
pas de "undefined" ; tous les retours sont des strings (aucun objet) ;
ligne 1 contient level + gate ; ligne 2 contient due + lesson + total.

## Livrable 3 : `skills/learn-build-review/SKILL.md`

Frontmatter : `name: learn-build-review`, description (routing : « Review
due flashcards from the global SM-2 deck in chat, inline mode. Use when the
learner asks to review cards without the dashboard. »), PAS de
disable-model-invocation (routable par le modèle ? → mets
`disable-model-invocation: true` : invoqué via /skill:learn-build-review —
une review ne doit pas se déclencher au milieu d'une tâche, cf. doc/06
« jamais au milieu d'une tâche »).

Contenu (anglais, port fidèle des règles lwc `/tmp/lwc/skills/review/
SKILL.md` + notre doc/06) :
- But : faire une review SM-2 en chat (mode inline / jours sans
  navigateur). Le DASHBOARD reste la voie principale (sidecar) ; ce skill
  est l'alternative en conversation.
- Procédure : lire `~/.learn-build/deck.json` avec `read` (source de
  vérité — jamais la mémoire du process) ; filtrer les cartes `due <=
  maintenant` ; en présenter UNE à la fois : recto, l'apprenant répond en
  texte libre dans le chat, puis ONLY révèle le verso ; demander le grade
  à l'apprenant (again/hard/good/easy — 4 boutons du dashboard =
  4 options numérotées en chat) ; noter via le tool `lb_answer` (le
  grading est fait par lb_answer/le serveur, JAMAIS estimé par le LLM).
- Jamais plus d'une carte à la fois ; jamais révéler le verso avant la
  réponse ; une review n'interrompt jamais une tâche en cours (si
  l'apprenant build, propose de reporter).
- Fin : résumé en une ligne (n cartes vues, x again, y good…) et
  rappel de l'URL dashboard.

## Contraintes

- widget.ts : imports pi OK pour la glue (c'est un fichier dédié), mais
  `statusWidgetLines` doit rester pur (aucun import pi au niveau de la
  fonction ; le fichier peut importer les types pi — le test importe le
  fichier ?? NON : le test ne doit PAS déclencher d'import pi → mets
  `statusWidgetLines` et `WidgetSnapshot` dans le même fichier mais
  VÉRIFIE que `node --test` peut importer le fichier (imports type-only
  effaçables par node 26 : `import type` fonctionne). Si l'import runtime
  de l'API pi casse le test, split le fichier (statusWidgetLines dans
  widget.ts SANS import runtime pi ; glue minimale acceptée dans index.ts
  — l'orchestrateur câble).
- TypeScript erasable. Ne modifie RIEN en dehors de `extensions/widget.ts`,
  `tests/widget.test.ts`, `skills/learn-build-review/`.
- Pas de sous-agents, pas de hc.

## Auto-vérification

`node --test tests/` tout vert (y compris tes widget tests) ; le skill
est du markdown pur ; relis doc/06 §Widget face à tes lignes.

## Rapport

`hc send t22 "p3b: widget + tests + skill review livrés, <n> tests verts + écarts"`.
