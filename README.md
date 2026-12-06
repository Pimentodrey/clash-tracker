# 👑 Tableau de bord du clan Clash Royale

Outil ultra-simple pour gérer le clan **Les Lames d'Or (#Q9QQVGVC)** à deux, depuis un téléphone ou un PC :
qui joue vraiment, qui porte le clan, qui sont les fantômes, où en est la guerre, et quoi faire aujourd'hui.

- **Gratuit** : GitHub Actions (collecte des données toutes les 15 min) + GitHub Pages (le site).
- **Zéro saisie manuelle** : tout est calculé à partir de l'API officielle Clash Royale.
- **Protégé par mot de passe** : les données sont chiffrées (AES-256) avec votre mot de passe.
- **Mode démo** : `https://<ton-lien>/?demo`, ou le bouton « Voir la démo » sur l'écran de connexion.

---

## 🚀 Mise en ligne

Ce dépôt est déjà public, branché à l'API (secret `CR_TOKEN`) et publié sur GitHub Pages.
**Il ne reste qu'une chose à faire : ajouter le mot de passe.**

### 1. Ajouter le mot de passe (obligatoire)
`Settings` → `Secrets and variables` → `Actions` → **New repository secret** :
- Name : `DASHBOARD_PASSWORD`
- Secret : le mot de passe que ton ami et toi taperez (12 caractères ou plus)

### 2. Lancer la première collecte
Onglet **Actions** → **Mise à jour des données du clan** (colonne de gauche) → **Run workflow** → **Run workflow**.
Au bout d'environ 1 minute la coche est verte ✅. L'historique de l'ancien outil (depuis le 15 novembre) est repris automatiquement.

### 3. Partager
Lien : **https://pimentodrey.github.io/clash-tracker/**
Envoie-le à ton ami, et le mot de passe par un autre message. Sur téléphone : menu du navigateur → **Ajouter à l'écran d'accueil**.
Démo sans mot de passe : https://pimentodrey.github.io/clash-tracker/?demo

### Si tu dois refaire la clé API un jour
<https://developer.clashroyale.com> → **My Account** → **Create New Key**, IP autorisée **`45.79.218.79`** (proxy RoyaleAPI), puis remplace le secret `CR_TOKEN`.

### Si Pages n'affiche pas le nouveau site
`Settings` → `Pages` → Source **Deploy from a branch**, branche **`main`**, dossier **`/docs`**.

### ⏱ Optionnel : des mises à jour vraiment toutes les 15 min
GitHub lance les tâches planifiées « quand il peut » : sur un petit dépôt, il en saute souvent (l'ancien outil tournait parfois toutes les 5 à 9 h).
Pour forcer un rythme régulier, gratuitement :
1. GitHub → photo de profil → `Settings` → `Developer settings` → `Personal access tokens` → **Fine-grained tokens** → **Generate new token**.
   Repository access : *Only select repositories* → `clash-tracker`. Permissions : **Actions : Read and write**. Expiration : 1 an.
2. Crée un compte gratuit sur <https://cron-job.org> → **Create cronjob** :
   - URL : `https://api.github.com/repos/Pimentodrey/clash-tracker/actions/workflows/update-data.yml/dispatches`
   - Toutes les 15 minutes
   - Onglet *Advanced* : méthode **POST**, en-têtes `Authorization: Bearer <ton token>` et `Accept: application/vnd.github+json`, corps `{"ref":"main"}`

## 📱 Les écrans

| Écran | À quoi ça sert |
|---|---|
| **Aujourd'hui** | Jour de guerre + compte à rebours, actions du jour, qui doit encore jouer, rappel à copier, objectif Légendaire, MVP de la semaine avec message de félicitations |
| **Membres** | Classement par score d'impact, badges, decks des 4 dernières semaines, filtres et tri |
| **Guerre** | Course de bateaux visuelle et prévision contre les 4 adversaires, decks de la semaine, historique, adversaires récurrents |
| **Décisions** | À exclure (avec les raisons), à surveiller, promotions et rétrogradations, message d'avertissement |
| **Clan** | Courbes : trophées de guerre, fame, participation, trophées, effectif, arrivées/départs |
| **Recruter** | Profil type à chercher (calculé sur vos meilleurs joueurs) et annonce prête à copier |

Touchez un joueur n'importe où pour ouvrir sa **fiche** : verdict en une phrase, message privé prêt à copier, détail du score, courbes, decks jour par jour.

## ⚖️ Les règles (modifiables)

Tout est dans [`docs/js/model.js`](docs/js/model.js), bloc `RULES` en haut du fichier.

- **Score d'impact 0-100** : guerre 60 % (decks joués + fame par deck sur les 4 dernières semaines), activité 15 %, dons 15 %, progression des trophées 10 %.
- **Badges** : 🔥 Pilier (80+), ✅ Solide (60-79), ⚠️ À surveiller (40-59), 👻 Fantôme (moins de 40, ou plus de 7 jours sans connexion).
- **Guerre** : 16 decks possibles par semaine. 12+ = OK, 8 à 11 = à surveiller, moins de 8 = semaine ratée.
- **Exclusion proposée** : 2 semaines ratées d'affilée, ou plus de 7 jours sans connexion.
- **Promotion aîné** : score 70+ et 12+ decks les 2 dernières semaines. **Co-chef** : score 85+, 14+ decks 4 semaines de suite, connecté tous les jours.
- Les **nouveaux** ne sont jugés que sur les semaines où ils étaient dans le clan.

## ❓ Questions fréquentes

**Les données ne se mettent plus à jour ?** Onglet Actions : regarde le dernier run en rouge et son message (clé API invalide, IP oubliée…). GitHub peut aussi décaler les runs planifiés de quelques minutes aux heures chargées, c'est normal.
Si GitHub a mis le workflow en pause (cela arrive après 60 jours sans activité sur le dépôt), clique sur **Enable workflow**.

**Changer le mot de passe ?** Ajoute un secret `DASHBOARD_PASSWORD_OLD` avec l'ancien, change `DASHBOARD_PASSWORD`, lance le workflow une fois, puis supprime `DASHBOARD_PASSWORD_OLD`. L'historique est conservé.

**C'est vraiment sécurisé ?** Les données publiées sont chiffrées en AES-256-GCM avec une clé dérivée du mot de passe (PBKDF2, 250 000 itérations) : sans le mot de passe, le fichier est illisible. Limite : c'est un mot de passe partagé unique (pas de comptes individuels), et toutes les infos de jeu sont de toute façon publiques sur RoyaleAPI. Ce qui est protégé, ce sont vos listes et décisions.

**Changer de clan ?** `Settings` → `Secrets and variables` → `Actions` → onglet **Variables** → `CLAN_TAG` = `#NOUVEAUTAG`.

## 🛠 Architecture

```
GitHub Actions (toutes les 15 min)
  scripts/update.mjs ──► proxy.royaleapi.dev ──► API officielle Clash Royale
        │  fusionne avec l'historique précédent (180 jours, 30 semaines de guerre)
        ▼
  branche `data` : data.enc.json (chiffré, un seul commit écrasé à chaque fois)
        ▲
GitHub Pages (dossier docs/) : site statique, déchiffre dans le navigateur
```

Aucune dépendance, aucun serveur, aucune étape de build.
