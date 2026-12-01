# 01 — Parcours d'une session (A→Z)

> Spécification v0.1. Source principale : vibe-wise (`behavior.md`, `onboarding.md`) + learn-with-claude (flux parallèle).

## Exemple de session (référence)

```text
Utilisateur : /compagnon learn
             Ajoute un système de login à mon app

✦ Build checkpoint : Protéger les routes

Comment vérifierais-tu qu'une requête vient d'un utilisateur connecté,
avant d'aller plus loin ?

Utilisateur : Je mettrais un jeton dans chaque requête et je le
              vérifierais avant de servir la page.

✦ Build checkpoint : Représenter la session

OK. Et comment ferais-tu le lien entre un jeton et son utilisateur,
sans recopier les données utilisateur dans le jeton ?

Utilisateur : Une table sessions avec user_id et un token aléatoire.
              Le token en cookie, user_id en base.

✦ Design checkpoint : Sessions

Proposé : table `sessions(user_id, token, expires_at)`, token aléatoire
en cookie httpOnly. Échanges : stockage serveur (+ révocation possible)
contre stateless/JWT (+ pas de lookup mais révocation difficile).

Ajouts proposés :
| Détail | Proposition | Pourquoi |
|---|---|---|
| Expiration | 7 jours glissants | Évite les sessions infinies |
| Cookie | httpOnly + SameSite=Lax | XSS/csrf de base |

❯ 1. Confirm and continue      — enregistre le design, continue le planning
  2. Discuss                   — poser des questions avant de décider

Utilisateur : 1

✦ Implementation checkpoint : Sessions

Je vais créer la migration `sessions`, le middleware de vérification et
la route de login, puis tester : token valide/invalide/expiré.

❯ 1. Implement this step
  2. Discuss

Utilisateur : 1
→ [le builder écrit le code ; en parallèle, la leçon apparaît dans le dashboard]

✦ Implementation report : Sessions

- `migrations/004_sessions.sql` : table sessions (user_id, token, expires_at).
- `src/middleware/auth.ts` : vérifie le cookie, charge la session, attache req.user.
- `src/routes/login.ts` : POST /login crée la session et pose le cookie httpOnly.
- Tests : 4/4 verts (token valide, invalide, expiré, user supprimé).
Le `expires_at` est vérifié dans le middleware (ligne 18) — c'est ta décision
d'expiration 7 jours qui s'applique là. Leçon « sessions vs JWT » dispo dans
le dashboard, 2 cartes ajoutées au deck (due demain).

Utilisateur : ok, et maintenant la page de profil
```

## Le déroulé complet

### 0. Restore (automatique, invisible)
`session_start` → si `.compagnon/profile.md` actif → message de restauration injecté dans le contexte (sans tour déclenché) : relit profile/progress/project-map, **cherche les décisions en attente dans tout `progress.md`**, ne répète pas l'onboarding ; le serveur dashboard démarre aussi automatiquement à ce moment (sauf mode off). Voir `03-ETAT-APPRENANT.md`.

### 1. Onboarding (première fois seulement)
Une question à la fois, via `compagnon_question` (picker) ou texte. Voir `03-ETAT-APPRENANT.md` §Onboarding.

### 2. Requête de build ordinaire
Une demande ordinaire (« ajoute X ») **reste** en mode apprentissage ; seul un `/compagnon pause`, un skip explicite ou `/compagnon level 0` court-circuite.

### 3. Checkpoints (le cœur)
- **✦ Build checkpoint** — question ouverte sur l'approche. Réponse en texte libre, croquis ou pseudocode. L'IA donne un feedback concis sur le raisonnement (pas d'éloge, pas de critiques gratuites), explique les concepts inconnus (**Concept** / **Why this matters**), et approfondit les follow-ups.
- **✦ Design checkpoint** — résumé du design proposé + trade-offs + tableau « Ajouts proposés » (Détail/Proposition/Pourquoi). Choix : `Confirm and continue` / `Discuss`. **Ne code rien.**
- **✦ Implementation checkpoint** — décrit les changements précis et le scope. Choix : `Implement this step` / `Discuss`. C'est **la seule** porte qui autorise le code.
- **✦ Implementation report** — quoi, où, comment ça marche, pourquoi ça colle à la décision, tests ajoutés/lancés + résultats réels (dire quand rien n'a été lancé).
- **✦ System check** — aux jalons : relier les pièces entre elles.

Règles détaillées : `02-CHECKPOINTS.md`.

### 4. Builder
Sur `Implement this step` validé : le builder écrit le code (hc → subagent → inline). Pendant ce temps, le gate (si on) bloque les edits de l'agent principal, et le **teacher** prépare la leçon + les cartes pour le dashboard. Voir `07-BUILDER.md`.

### 5. Apprentissage parallèle (jamais bloquant)
- Leçon créée pour l'étape : questions predict-first (avant le code), `check` (concept), `diff` (sur le vrai diff), walkthrough `{file, line, what, why}`.
- Cartes ajoutées au deck global SM-2. Question ratée → carte due dans 10 min.
- Widget TUI : progrès + cartes dues + URL dashboard. Rappel des dues : **une fois par session, à une pause naturelle, jamais au milieu d'une tâche**.
- Réponses faites dans le dashboard : notées côté serveur, puis **rapportées au tour suivant** en une ligne (« Missed: "X" → clarifie en UNE phrase »).

### 6. Fin de session / compaction
Les décisions en attente survivent (customInstructions de compaction + ré-injection). « Restarting or compacting is not approval. »

## Cadence (calibrée par taille de tâche — learn-with-claude)

| Taille de tâche | Comportement |
|---|---|
| Trivial (typo, renommage local) | Pas de checkpoint, pas de leçon ; 1 ligne de note |
| Small (petite feature, bug) | Checkpoints resserrés ; leçon légère (1 note + 1 carte) |
| Real (feature complète) | Flux complet : checkpoints + leçon + quiz + walkthrough |

Modifiable à tout moment en chat (« plus/moins de checkpoints ») → consigné dans `profile.md`.
