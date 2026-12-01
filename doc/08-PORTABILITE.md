# 08 — Portabilité

> Spécification v0.1. Sources : `~/research/portability.md` (pi 1.7.0), `~/research/orchestrators.md` (T3/Paseo/PandaCode/MonoCode).

## Le critère

**« Marche partout où `pi --mode rpc` marche. »** pi 1.7.0 n'a pas d'ACP ; ses surfaces externes : `--mode rpc` (JSONL stdio), SDK (`createAgentSession`), MCP. Les orchestrateurs cibles ont **tous** pi en provider natif via ce RPC :

| Orchestrateur | Intégration pi |
|---|---|
| T3 Code | Provider built-in + ACP générique (registry/commande locale) ; skills/remontée des commandes dans l'UI (menu `$`) |
| Paseo | `pi --mode rpc` + catalogue ACP ; config `~/.paseo/config.json` |
| PandaCode | « Pi et omp via le mode RPC de Pi » ; gère `PI_CODING_AGENT_DIR` |
| MonoCode | `pi --mode rpc` (NDJSON stdin/stdout) ; catalogues de commandes (`provider/pi.rs`) |

## Matrice capacités × modes

| Capacité | TUI | Print | JSON | RPC (orchestrateur) |
|---|---|---|---|---|
| Skill `compagnon` + checkpoints en chat | ✅ | ✅ | ✅ | ✅ |
| Restore `session_start` | ✅ | ✅ | ✅ | ✅ |
| Gate `tool_call` / dial / budget | ✅ | ✅ | ✅ | ✅ |
| Capture proactive `turn_end` | ✅ | ✅ | ✅ | ✅ |
| Dashboard web 127.0.0.1 | ✅ (lien ; auto-open si `autoOpen` on) | ✅ (lien) | ✅ (lien) | ✅ (lien) |
| `compagnon_question` (picker) | ✅ `ui.select`/custom | ◐ texte | ◐ texte | ✅ dialog JSON (l'UI externe affiche) |
| Widget progrès/dues | ✅ `setWidget` | ➖ no-op | ➖ no-op | ◐ info via events/notify |
| Builder hc | ✅ (+ pane si Herdr) | ✅ CLI | ✅ CLI | ✅ CLI |
| Commandes `/compagnon` | ✅ | ✅ | ✅ | ✅ (listées par `get_commands`) |

## Règles de code (obligatoires)

1. **Guarder l'UI** : `ctx.mode === "tui"` pour `setWidget`/composants custom ; `ctx.hasUI` pour les dialogs ; fallback texte **toujours** implémenté.
2. **Jamais de blocage sans UI** : timeout sur chaque dialog ; `compagnon_question` retourne l'instruction de fallback (question en texte, fin de tour, attente).
3. **Jamais parser l'écran ou stderr** de pi (l'écran n'est pas une API) : utiliser les events JSON (`get_entries`, `agent_settled`, tool events). « Do not parse stderr as protocol data. »
4. **Pas de commandes TUI built-in** (`/settings`, `/hotkeys`) : elles ne s'exécutent pas via `prompt` en RPC — uniquement nos commandes enregistrées et `/skill:compagnon`. Note client : T3 Code déduplique par nom et masque une commande d'extension homonyme d'un skill → d'où l'alias `/comp` (doc/04). Paseo affiche les deux telles quelles.
5. **Chargement identique** : packages pi chargés pareil en TUI/print/json/rpc ; seule l'UI se dégrade. Les commandes d'extension sont listées par `get_commands`.
6. **herdr-app/hc = affichage/confort uniquement** : labels `herdr.*` jamais requis ; hc détecté, jamais supposé ; sans eux → subagent/CLI, tout continue.
7. **Dashboard = surface universelle** : loopback, zéro dépendance, marche dans tous les modes — la progression et les quiz ne dépendent jamais de l'orchestrateur.
8. Pas d'ACP, pas de pont à prévoir ; pas de préparation Rex (oublié).
9. **Serveur dashboard auto seulement si mode != off** : à `session_start` le serveur démarre si le compagnon est actif ; `/compagnon dashboard` (URL seule) et `/compagnon dashboard open` (URL + navigateur) restent disponibles manuellement dans tous les modes.

## Tests de portabilité (avant toute release)

1. `pi --mode rpc --no-session` + client minimal (pattern `examples/rpc-client.ts`) : `compagnon_question` dialog + fallback, gate deny/allow, `session_start` restore, dashboard servi, `/compagnon*` listées par `get_commands`.
2. TUI : widget, picker options+descriptions, `/compagnon dashboard open` ; auto-open navigateur seulement si `autoOpen` on.
3. print/json : aucun crash, questions texte, capture et gate actifs.
4. Un parcours orchestrateur réel (au moins un de T3/Paseo/PandaCode/MonoCode) avec le package installé user-level.
