# IK Atelier 4 — mise en ligne et installation

## 1. Publier sur GitHub Pages (gratuit, une seule fois)

1. Créez un compte sur https://github.com (si besoin).
2. Cliquez sur **New repository** → nom : `ik-atelier4` → **Public** → **Create repository**.
3. Sur la page du dépôt : **Add file → Upload files**, glissez **tout le contenu** du dossier
   (`index.html`, `app.js`, `style.css`, `sw.js`, `manifest.webmanifest`, le dossier `icons`).
   Inutile d'envoyer `LISEZMOI.md` ni le dossier `.claude`.
4. **Commit changes**.
5. **Settings → Pages** → Source : *Deploy from a branch* → Branch : `main` / `(root)` → **Save**.
6. Après 1 à 2 minutes, l'adresse s'affiche : `https://VOTRE-PSEUDO.github.io/ik-atelier4/`

> Le dépôt est public : le code est visible, mais **vos déplacements ne le sont pas**
> (ils restent uniquement dans le téléphone).

## 2. Installer sur Android

1. Ouvrez l'adresse ci-dessus dans **Chrome**.
2. Menu ⋮ → **Ajouter à l'écran d'accueil** → **Installer**.
3. L'icône « IK Atelier 4 » apparaît ; l'application s'ouvre en plein écran et fonctionne
   hors ligne (sauf suggestions d'adresses et calcul des km, qui demandent du réseau).

## 3. Premier lancement

Onglet **Réglages** :
- **Adresse de l'atelier** : tapez l'adresse exacte et choisissez-la dans la liste
  (par défaut, le centre de Moustoir-Ac est utilisé) → **Enregistrer les réglages**.
- Véhicule, puissance fiscale (CV), signature (au doigt) → enregistrer.
- Barème : onglet **Année** (0,493 €/km par défaut, modifiable pour chaque année).

## 4. Sauvegarde

Les données sont dans le navigateur du téléphone. **Faites une sauvegarde régulière**
(Réglages → *Sauvegarder mes données*) : un fichier `.json` est créé, à envoyer par mail
ou à mettre sur Drive. *Restaurer une sauvegarde* recharge ce fichier (par ex. sur un
nouveau téléphone).

⚠️ Désinstaller l'application ou « effacer les données » de Chrome supprime les déplacements :
sauvegardez avant.

## 5. Mettre à jour l'application

Remplacez les fichiers dans le dépôt GitHub (Upload files) ; le téléphone prend la nouvelle
version au lancement suivant. Pour forcer la mise à jour hors ligne, changez `ik-atelier4-v1`
en `v2` dans `sw.js`.

## Itinéraires

- Suggestions d'adresses et kilométrage : **API IGN Géoplateforme** (gratuite, sans clé),
  testée et fonctionnelle depuis l'application.
- Secours facultatif : **OpenRouteService**. Créez une clé gratuite sur
  https://openrouteservice.org/dev/#/signup et collez-la dans Réglages ; elle ne sert que si
  l'IGN ne répond pas.
- Le kilométrage reste toujours modifiable à la main.
