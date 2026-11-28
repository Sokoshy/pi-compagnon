# Phase 3-c — `server.ts` + `dashboard/dashboard.html` (invariants anti-fuite)

Tu es l'agent SECURITY de **pi-learn-build**. Tu livres le dashboard web
local : un serveur HTTP **in-process dans l'extension** (pattern pi-teach)
et une page unique HTML statique (zéro dépendance, zéro build step). Ce
composant est sécurité-critique : les réponses des quiz ne doivent JAMAIS
fuir avant que l'utilisateur ait répondu, et le grading se fait côté
serveur.

## Contrat à lire AVANT d'écrire

1. `doc/06-DASHBOARD-ET-SM2.md` EN ENTIER — TA spec (serveur, onglets,
   invariants, deck, concepts).
2. `doc/08-PORTABILITE.md` §Règles 6-7 (herdr/hc jamais requis ; dashboard
   = surface universelle loopback zéro dépendance).
3. `doc/09-ARCHITECTURE.md` (server.ts, dashboard/, événement
   session_shutdown close).
4. `README.md` §Dashboard.
5. Sources à adapter fidèlement (MIT) :
   - `/tmp/lwc/mcp/dashboard.js` (141 l.) — le pattern serveur complet :
     fingerprint BUILD, health, stamp/state poll, Origin check, grading
     serveur, pool de quiz SANS answerIndex + `reveal` seulement après
     une réponse correcte, port scan +10, unref, viewerActive.
   - `/tmp/lwc/mcp/dashboard.html` (956 l.) — la page : onglets Live /
     Review / Quiz / Lessons / Progress, thème clair/sombre, fetch pur.
   - Pattern pi-teach (serveur in-process) : le dashboard vit DANS le
     process de l'extension pi (pas de child process).
6. `extensions/deck.ts` (livré par p3a — lis les types réels : loadDeck,
   dueCards, gradeCard, answerQuiz, liveLessons, progress, takeUnreported,
   deckFilePath) et `extensions/config.ts` (port défaut 4747).
7. Docs pi : `/home/sokoslay/.local/share/mise/installs/pi/1.7.0/pi/docs/
   extensions.md` — §« Long-lived resources and shutdown » (resources
   session-scoped, unref, session_shutdown) et §ExtensionContext.

## Invariants (doc/06 — tests obligatoires, un audit suivra)

1. **Bind loopback uniquement** : `127.0.0.1` — jamais `0.0.0.0`.
2. **Port** : `config.dashboard.port` (défaut 4747) + balayage 10 ports si
   occupé ; `server.unref()` ; close sur ordre explicite.
3. **Grading côté serveur** : `/api/answer` appelle `answerQuiz` (deck)
   avec `source: "dashboard"` ; le client ne calcule JAMAIS correct/incorrect.
4. **La réponse correcte n'est JAMAIS envoyée avant la réponse de
   l'utilisateur** : le pool `/api/state` expose les quiz SANS
   `answerIndex` ; un champ `reveal` (réponse + explication) n'apparaît
   qu'après qu'une tentative CORRECTE existe (port lwc : une question
   ratée reste un vrai retry). Les flashcards du Review montrent le verso
   seulement via un endpoint dédié après action explicite.
5. **Origin check sur les POST** : un `Origin` dont le host ≠ `Host` → 403.
6. **Questions non répondues restent ouvertes** (retry/filter côté client).
7. **La session n'attend jamais une réponse dashboard** : le serveur est
   complètement asynchrone par rapport à l'agent ; `start()` ne bloque pas.
8. Zéro dépendance, zéro build : `dashboard/dashboard.html` = UN fichier
   (fonts système ; PAS de fichier .woff2, PAS de CSS/JS externe).

## Interface à livrer

```ts
// extensions/server.ts
export interface DashboardHandle { url: string | null; }
export function createDashboard(opts: {
  getDeckDir(): string;            // ~/.learn-build (config)
  getPort(): number;              // config.dashboard.port
  getPage(): string;              // dashboard/dashboard.html lu une fois
}): DashboardHandle & {
  start(): Promise<string | null>;  // démarre si pas déjà ; URL ou null si échec (JAMAIS throw)
  url(): string | null;
  stop(): void;                     // close idempotent
  viewerActive(): Promise<boolean>; // une tab a pollé < 10 s
};
// + export function openBrowser(url: string): boolean;  // xdg-open/open détaché, jamais bloquant
```

## Page `dashboard/dashboard.html`

Porte la page lwc (structure, onglets, thème) avec les adaptations :
- Titre « pi-learn-build » ; supprime les @font-face (fonts système) ;
  conserve le thème clair/sombre + le toggle localStorage.
- Onglets EXACTS doc/06 : **Live** (leçon en cours : notes de concept,
  questions predict-first, check, diff, walkthrough `{file, path:line,
  what, why}`) · **Review** (cartes dues, touches 1–4 =
  again/hard/good/easy) · **Quiz** (retry/filter, réponses restées
  ouvertes si non répondues) · **Lessons** (historique par projet) ·
  **Progress** (résumé, activité 14 jours, streak, topics weakest-first,
  « force mémoire » new/learning/young/mature).
- Endpoints : `GET /` (page), `GET /api/health` (app id + BUILD
  fingerprint), `GET /api/stamp` (mtime deck — poll léger), `GET
  /api/state` (state complet SANS answerIndex), `POST /api/grade`
  {card_id, grade}, `POST /api/answer` {quiz_id, chosen_index} →
  answerQuiz(source dashboard) → réponse contient correct + bonne réponse
  + explication (À CE MOMENT-là seulement). 404 sinon ; 403 Origin
  cross-site ; 400 JSON invalide ; body POST ≤ 1 Mo.
- Poll `/api/stamp` ~2 s → refetch state seulement si changé (port lwc).

## Contraintes

- server.ts : `node:http` + node built-ins + imports relatifs
  (`./deck.ts`, `./config.ts`) — le serveur EST la glue, il peut être
  importé par index.ts ; mais TOUT le chemin requête/réponse est
  try/catch (une erreur serveur ne doit JAMAIS crasher pi) et `start()`
  ne throw jamais.
- La page : HTML+CSS+JS vanilla dans UN fichier ; aucune requête réseau
  autre que l'API locale ; pas d'eval ; pas de dépendance CDN.
- TypeScript erasable. Ne modifie RIEN en dehors de `extensions/server.ts`
  et `dashboard/dashboard.html`. Pas de sous-agents, pas de hc.
- Auto-tests : écris dans le header de server.ts un tableau auto-audit
  (10 vecteurs : GET /api/state sans answerIndex, Origin cross-site,
  answer → reveal après correct, port occupé → scan, double start, stop
  idempotent, body 2 Mo → destroy, URL traversal /../../etc/passwd → 404
  fixe, bind 127.0.0.1 vérifié, poll sans blocage). Un audit
  indépendant suivra.

## Rapport

`hc send t22 "p3c: server.ts + dashboard.html livrés + auto-audit <n> vecteurs + écarts"`
(rapport long → `tasks/p3c-report.md`).
