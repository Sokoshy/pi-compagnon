# Phase 3-c — rapport (`extensions/server.ts` + `dashboard/dashboard.html`)

**Statut : livré, tout vert.** Aucun sous-agent lancé, aucun `hc` pendant le
travail (seulement le message de rapport final). Périmètre respecté : deux
fichiers livrés (+ ce rapport, prévu par la tâche) — `git status` ne montre
rien d'autre de ma part (`extensions/index.ts`, `decisions.md`,
`THIRD-PARTY-NOTICES.md`, `widget.ts`, … étaient déjà modifiés/untracked avant
le début, p3b est arrivé en parallèle pendant l'exécution).

| Fichier | Lignes | Rôle |
|---|---|---|
| `extensions/server.ts` | 519 (dont ~100 de doc + table d'auto-audit) | serveur HTTP in-process, bind `127.0.0.1`, port scan +10, `unref`, Origin check, grading serveur, anti-fuite |
| `dashboard/dashboard.html` | 852 | page unique vanilla (HTML+CSS+JS inline), onglets Live/Review/Quiz/Lessons/Progress, thème clair/sombre, zéro dépendance |

```
node --test /tmp/p3c-audit.test.ts   → 1 test, 10 vecteurs + extras : PASS
                                      (v1 no answerIndex/reveal null/backs null · v2 Origin 403 ·
                                       v3 reveal après correct seulement + lapse card · v4 scan port + reuse même BUILD ·
                                       v5 double start · v6 stop idempotent + port fermé · v7 body 2 Mo → ECONNRESET, serveur vivant ·
                                       v8 /../../etc/passwd → 404 · v9 non atteignable sur 192.168.1.52, OK sur 127.0.0.1 ·
                                       v10 51 requêtes concurrentes en 25 ms)
node --test tests/                   → tests 121 · pass 121 · fail 0 (inchangé)
tsc --strict --erasableSyntaxOnly    → 0 erreur sur server.ts (+ deck/config) et sur un
                                      fichier qui mime l'usage exact d'index.ts (createDashboard/openBrowser)
node --check (JS inline de la page)  → OK ; page sans http(s)://, sans woff2/@font-face, sans eval,
                                      onglets exacts, poll /api/stamp = 2000 ms
~/.learn-build/                      → intact (config.json seul, mtime inchangé) — l'audit tourne
                                      dans des fs.mkdtempSync
```

---

## 1. Interface livrée (contrat tasks/p3c-server.md)

```ts
export const APP_ID = "pi-learn-build";
export interface DashboardOptions { getDeckDir(): string; getPort(): number; getPage(): string; }
export interface DashboardHandle {
  start(): Promise<string | null>;   // démarre si pas déjà ; ne throw JAMAIS (null si échec)
  url(): string | null;              // URL courante (serveur propre OU réutilisé, même BUILD)
  stop(): void;                      // close idempotent (+ closeAllConnections)
  viewerActive(): Promise<boolean>;  // poll < 10 s (sonde le serveur propriétaire si réutilisé)
}
export function createDashboard(opts: DashboardOptions): DashboardHandle;
export function openBrowser(url: string): boolean;  // xdg-open/open détaché, jamais bloquant
```

## 2. Routes servies (aucune ne mappe un chemin URL vers le disque → traversal = 404 fixe)

| Route | Réponse |
|---|---|
| `GET /` | la page, `text/html; charset=utf-8`, `no-store` |
| `GET /api/health` | `{ app: "pi-learn-build", build: <sha1(page+server.ts)[:12]>, lastSeen }` |
| `GET /api/stamp` | `{ stamp }` = mtime de `deck.json` (poll léger, rafraîchit `lastSeen`) |
| `GET /api/state` | `{ stamp, mode, lives, progress(+mode), due, quizzes, lessons }` — **sans `answerIndex`, `reveal: null` tant qu'aucune tentative correcte, `due[].back: null`** |
| `POST /api/grade` | `{card_id, grade}` → `deck.gradeCard` (grading 100 % serveur) |
| `POST /api/answer` | `{quiz_id, chosen_index}` → `deck.answerQuiz(source: "dashboard")` ; la réponse contient `correct` + bonne réponse + explication **à ce moment-là seulement** |
| `POST /api/reveal` | `{card_id}` → `{card_id, back}` — verso de flashcard, action explicite uniquement (invariant 4, plus strict que lwc) |
| sinon | 404 · Origin cross-site → 403 · JSON invalide → 400 · body > 1 Mo → socket détruit sans réponse |

Port : `config.dashboard.port` (défaut 4747) + balayage de 10 ports ; un port
servant un `/api/health` du même `app` + même `build` est **réutilisé** (jamais
deux serveurs, jamais de mélange de versions) ; `server.unref()` ; `stop()`
idempotent appelé par `index.ts` sur `session_shutdown`.

## 3. Invariants doc/06 → vecteurs d'audit (header de server.ts, rejoués OK)

1. bind `127.0.0.1` uniquement — v9 (refusé sur l'IP externe, OK en loopback) ;
2. port config + scan 10 + `unref()` + close explicite — v4/v6 ;
3. grading serveur via `answerQuiz(source:"dashboard")` — v3 + extras (`/api/grade`) ;
4. **réponse jamais envoyée avant la réponse de l'utilisateur** — v1 (pool sans
   `answerIndex`/`explanation`, `reveal: null`, backs `null`, live sans
   `correctIndex`) + v3 (wrong → `reveal` reste null = vrai retry ; correct →
   `reveal` + réponse dans le POST ; miss → carte due à 10 min) + `POST
   /api/reveal` pour les versos de flashcards ;
5. Origin ≠ Host → 403 sur **tous** les POST (y compris `/api/reveal`) — v2 ;
6. questions non répondues restent ouvertes (retry/filter côté client) — v1/v3 ;
7. la session n'attend jamais : `start()` async ne throw jamais, `unref`, poll
   non bloquant — v10 (51 requêtes en 25 ms) ;
8. zéro dépendance/zéro build : un fichier HTML, fonts système, fetch relatif
   uniquement, pas d'eval — vérifié sur la page servie.

## 4. Adaptations vs la source lwc (fidélité + deltas documentés)

- **Titre/marque** « pi-learn-build », clé localStorage `pi-learn-build.theme` ;
  `@font-face`/fichiers Geist supprimés → piles système (`ui-sans-serif…`,
  `ui-monospace…`) ; thème clair/sombre + toggle conservés.
- **Onglets exacts** doc/06 : Live / Review / Quiz / Lessons / Progress (rail +
  tabs mobile), poll `/api/stamp` à **2 s** (lwc : 1,5 s).
- **Header agents/sessions/cloche/Notification supprimé** (pas d'agents portés,
  D22) ; `mode` non lu par la page mais fusionné dans `progress` côté serveur
  (config.ts propriétaire).
- **Versos de flashcards via endpoint dédié** `POST /api/reveal` après l'action
  explicite « Show answer » (Space/Enter/clic) — lwc les embarquait dans
  `/api/state` ; ici ils sont stripés du state (invariant 4 renforcé).
- **Live** : notes de concept (lockées tant que la predict associée n'est pas
  répondue), questions predict/check/diff, walkthrough `{file, what, why}`,
  score partiel — port 1:1 via `liveLessons()`.
- **Review** : cartes dues, touches 1–4 = again/hard/good/easy, « again » remet
  la carte dans la file de session.
- **Quiz** : rounds (smart/missed/weak/par leçon), filtres all/passed/missed/new,
  « Show answer » seulement quand `reveal` existe (donc après un correct).
- **Lessons** : historique par projet, dépliable (critique, changes, concepts).
- **Progress** : résumé, activité 14 j, streak, topics weakest-first, force
  mémoire new/learning/young/mature, leçons récentes.

## 5. Décisions délibérées (écarts vs le sketch de la tâche)

- `DashboardHandle.url` est une **méthode** `url()` (index.ts appelle
  `dashboard.url()`) ; un champ et une méthode ne peuvent pas partager le nom.
- `getPage()` est appelée une fois et mise en cache ; si elle throw ou renvoie
  vide, repli sur `../dashboard/dashboard.html` relatif au module (index.ts
  n'était pas encore câblé pendant le dev — p3b a depuis ajouté sa propre
  `dashboardPage()` ; les deux chemins servent le même fichier).
- `url()`/`viewerActive()` savent rapporter un serveur **réutilisé** (même BUILD,
  autre session) sans le fermer au `stop()` — sémantique lwc.
- 404 pour carte inconnue sur `/api/reveal` ; 400 pour quiz/carte/grade invalide
  sur `/api/answer` et `/api/grade` (parité lwc : les erreurs de validation du
  deck → 400 avec message).

## 6. Notes pour l'audit indépendant

- Script d'audit ad hoc (non commité, la tâche interdit tout fichier hors
  périmètre) : `/tmp/p3c-audit.test.ts` — rejouable via
  `node --test /tmp/p3c-audit.test.ts`.
- Vecteurs supplémentaires vérifiés : JSON invalide → 400, route inconnue →
  404, GET sur route POST → 404, grade invalide → 400, reveal carte inconnue →
  404, Origin sur `/api/reveal` → 403, `stamp` suit le mtime du deck, page servie
  sans ressource externe, `health.build` = 12 hexa.
- Le serveur ne tient jamais le process pi : `unref()` + `stop()` sur
  `session_shutdown` (index.ts) ; tout le chemin requête/réponse est try/catch.
