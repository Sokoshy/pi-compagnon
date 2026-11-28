# 10 — Phases & critères d'acceptation

> Spécification v0.1. Chaque phase laisse le package **utilisable** ; on peut s'arrêter à tout moment sans rien casser. Estimations pour un dev assisté.

## Phases

### Phase 0 — Skill seul
Porter `skills/compagnon/` (SKILL.md + behavior.md + onboarding.md + state-templates.md) : outils pi (`read`, `fffind`), `compagnon_question` remplacé par questions texte à options numérotées, suppression de la section Codex, crédits MIT.
**Critères** : `/skill:compagnon` dans un projet vierge → onboarding complet, `.compagnon/` créé, checkpoints Design/Implementation posés en chat, recap ≤ 3 lignes ; restore **non** automatique (pas d'extension), pas de dashboard.

### Phase 1 — Question + gate + restore
Extension : `compagnon_question` (TUI/RPC/texte + timeouts), `state.ts` (+ port des tests session_start), `session_start`/compaction restore, `pending.md` au moment où on pose, gate polarité approbation (niveau 1, **off** par défaut), `/compagnon learn|status`.
**Critères** : gate ON → write sans checkpoint → bloqué avec raison + échappatoires ; « Implement this step » → écriture (budget 10) ; restart → approbation perdue, checkpoint re-présenté ; `state.test.ts` vert ; TUI + print + rpc testés.

### Phase 2 — Dial
`levels.json`, `/compagnon level 0-5`, `ship [min] <raison>`, `pause/resume`, gate armé par défaut au niveau 1 (si activé), appendEntry + renderer du statut.
**Critères** : `level 3` → tout write deny ; `ship 5 test fix` → permis puis re-armé ; budget/jour tenu ; `gate.test.ts` vert (niveaux × outils × patterns bash).

### Phase 3 — Dashboard + widget + SM-2
`deck.ts` (port store.js + tests lwc), `server.ts` + `dashboard.html` (onglets, grading serveur, réponse jamais fuitée), widget TUI, `/compagnon dashboard|mode`, skill `compagnon-review`.
**Critères** : une leçon réelle → items visibles live dans le navigateur ; carte ratée due à 10 min ; widget sous l'éditeur en TUI, no-op print/json ; review en chat grade (again/hard/good/easy) ; **kill navigateur en milieu de leçon → le build continue**.

### Phase 4 — Proactif + builder
`capture.ts` (flush par tour : mutations, quiz ouverts, vu/validé), `concepts.json` + injection des shaky dans le restore, `before_agent_start` → takeUnreported (missed → 1 phrase), rappel dues 1×/session à une pause naturelle, `builder.ts` (hc → subagent → inline) + `compagnon-builder.md`.
**Critères** : deux sessions dans deux projets → même deck global, concepts cross-projets ; réponse ratée dashboard → 1 phrase au run suivant, **zéro interruption** ; builder hc avec pane Herdr si dispo, subagent sinon, cleanup OK ; `deck.test.ts` vert.

### Phase 5 — Hors-dev (plus tard)
`reference/domain-lexicon.md`, champ `Domain` dans profile.md, `domain-map.md`, vérifier gate/dashboard sur artefacts non-code.
**Critères** : session « écrire une nouvelle » : checkpoints adaptés, cartes SM-2 hors code, aucun vocabulaire dev imposé.

### Release v0.1 (transverse)
1. **Tests de portabilité** complets (doc/08 §Tests) : rpc + TUI + print/json + 1 orchestrateur réel.
2. **Réconciliation doc ↔ code** : relire README + doc/ face au comportement réel ; corriger tout écart (noms de commandes, défauts, formats). *Les docs écrites avant l'implémentation dérivent toujours — cette passe est obligatoire, pas optionnelle.*
3. `pi install` depuis le chemin local OK, aucun warning au chargement.

## Non-régressions permanentes (à chaque phase)

- Un build request ordinaire **sans** mode actif se comporte comme pi standard (zéro intrusion).
- `--no-extensions` ou package retiré → pi fonctionne parfaitement (aucun état cassé).
- Le learning ne doit **jamais** empêcher de coder (fail-open des hooks, erreurs muettes).
- Docs mises à jour dans la même PR que le changement de comportement.
