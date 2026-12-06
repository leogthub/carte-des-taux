# Carte des taux

Une carte du monde des **taux directeurs** des banques centrales, avec pour chaque pays une fiche
(taux directeur sur 10 ans, courbe des taux d'État, récap en 3 lignes), un panneau d'**actualités
des banques centrales** en continu et un **récap du jour**.

![Aperçu de la carte](captures/carte.jpg)

## Ce que fait le site

- **Carte** : chaque pays couvert est coloré selon son taux directeur (38 banques centrales,
  dont la BCE, la Fed, la Banque d'Angleterre, la BNS, la Banque du Japon, la Banque du Canada,
  la RBA, la Banque populaire de Chine, la RBI et la Banque centrale du Brésil).
- **Fiche pays** (clic sur un pays) : taux actuel, récap en 3 lignes, graphique sur 1, 3, 5 ou 10 ans,
  courbe des taux d'État du jour comparée à celle d'il y a un mois (États-Unis, zone euro),
  taux à 10 ans de la France (OAT), de l'Allemagne, de l'Italie et de l'Espagne avec l'écart au Bund.
- **Actualités** (à gauche) : dernières annonces des banques centrales, avec recherche et filtres
  par région et par banque. « Voir sur la carte » ouvre la fiche du pays.
- **Récap du jour** : une synthèse écrite automatiquement à partir des chiffres, trois signaux
  à retenir et le tableau de tous les taux.
- Lisible sur téléphone.

## Lancer le site sur son ordinateur

Il faut seulement [Node.js](https://nodejs.org) (version 18 ou plus). Aucune installation de paquet.

1. Ouvrir un terminal dans le dossier du projet :
   ```powershell
   cd C:\Users\leocm\Projets\carte-des-taux
   ```
2. Télécharger les dernières données (prend environ 30 secondes) :
   ```powershell
   npm run maj
   ```
3. Démarrer le site :
   ```powershell
   npm start
   ```
4. Ouvrir **http://localhost:8080** dans le navigateur. Pour arrêter : `Ctrl + C` dans le terminal.

## D'où viennent les données

Tout est gratuit, public et sans clé d'accès.

| Donnée | Source | Fréquence |
|---|---|---|
| Taux directeurs (38 pays) | [BRI – Banque des règlements internationaux](https://data.bis.org/topics/CBPOL) | quotidienne |
| Courbe des États de la zone euro notés AAA (3 mois à 30 ans) | [BCE – ECB Data Portal](https://data.ecb.europa.eu/) | quotidienne |
| Taux à 10 ans France (OAT), Allemagne, Italie, Espagne | BCE – ECB Data Portal (taux à long terme) | mensuelle |
| Courbe des Treasuries américains (3 mois à 30 ans) | [FRED – Réserve fédérale de Saint-Louis](https://fred.stlouisfed.org/) | quotidienne |
| Taux à 10 ans des autres pays (Royaume-Uni, Japon, Canada…) | OCDE, via FRED | mensuelle |
| Actualités | Flux RSS de la BCE, de la Fed, de la Banque d'Angleterre, de la Banque du Japon, de la BNS, de la RBI, de la Banque centrale du Brésil et discours de banquiers centraux publiés par la BRI | à chaque mise à jour |

Le script `scripts/mise-a-jour.mjs` télécharge tout et l'enregistre dans le dossier `data/`.
Le site ne lit ensuite que ces fichiers : il reste rapide et marche même si une source est en panne.
Une série qui n'a plus été publiée depuis 6 mois est écartée, pour ne jamais afficher un chiffre périmé.

**Limites connues de cette version**

- Courbe complète de l'OAT (2, 5, 10, 30 ans) au jour le jour : elle est publiée par la Banque de France
  (Webstat), dont l'accès demande une clé gratuite à créer soi-même. En attendant, la fiche zone euro
  montre la courbe AAA de la BCE et l'OAT 10 ans en moyenne mensuelle.
- Les flux RSS de la Banque du Canada et de la RBA bloquent les téléchargements automatiques.
- Pas de taux d'État gratuit et fiable pour la Chine et le Brésil.

## Mettre le site en ligne gratuitement (GitHub Pages)

1. Créer un compte sur [github.com](https://github.com) et un nouveau dépôt public, par exemple `carte-des-taux`.
2. Envoyer le projet sur ce dépôt (GitHub affiche les commandes à copier après la création du dépôt).
3. Dans le dépôt : **Settings → Pages → Source : GitHub Actions**.
4. Le fichier `.github/workflows/mise-a-jour.yml` fait le reste : deux fois par jour, GitHub télécharge
   les nouvelles données et republie le site. On peut aussi le lancer à la main depuis l'onglet **Actions**.
5. Le site est alors visible à l'adresse `https://<votre-identifiant>.github.io/carte-des-taux/`.

## Organisation des fichiers

```
index.html                 la page
css/style.css              le style (thème sombre, « terminal de marché »)
js/app.js                  la carte, les fiches, les actualités et le récap
js/pays.js                 la liste des pays et des flux RSS (à modifier pour en ajouter)
scripts/mise-a-jour.mjs    le téléchargement des données
scripts/serveur.mjs        le petit serveur local (npm start)
data/                      les données téléchargées
captures/                  des captures d'écran du site
```

Les récaps sont générés automatiquement à partir des chiffres. Données indicatives, sans valeur de conseil.
