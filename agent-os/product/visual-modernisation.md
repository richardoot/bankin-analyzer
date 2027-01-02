# Modernisation visuelle

Plan écrit le 2027-01-02, après validation des maquettes par Richard. Rien n'est codé.

Maquettes (page « Maquettes », cliquables, chiffres fictifs) :
https://claude.ai/artifact/SuDkb6hMMqrGPrAHbRX3QZ

## But

Une app plus lisible, qui met en avant les données importantes et les parcours réels,
du plus fréquent au moins fréquent : vérifier les nouvelles opérations, suivre le budget,
lire l'analyse, se faire rembourser, créer un budget, puis le reste.

## Décisions de Richard

**Apparence**

- Police Archivo, encre `#15202B`, surligneur jaune `#FFE45C`, sans cartes, menu latéral.
- Montants à l'encre, plus de teinte par nature.
- Plus d'emojis de catégories ; plus de couleur d'étiquette ni de famille à l'écran.
- Boutons d'action noirs. Cela règle le contraste du vert actuel (3,77:1).

**À pointer**

- Trois sections : « À regarder », « Reconnues », « En attente de remboursement ».
- Par compte bancaire, avec « Tous ». Pas de signalement « mauvais compte ».
- Une dépense qui attend un remboursement ne se pointe pas, en lot non plus.
- Toute opération de revenu peut régler un remboursement ; un règlement = une personne.
- Le revenu et les dépenses qu'il solde se pointent ensemble.
- Une opération pointée reste visible tant que la page est active.

**Budget, Analyse, Tendances**

- Budget : un mois (le mois en cours à l'ouverture) ou toute la période, comparable à une période passée.
- « Vie courante / Tout » et « Remboursements déduits » sont partagés entre les trois pages.
- Le mois en cours reste hors des moyennes ; « d'habitude » est la médiane.
- Une part due sort du budget dès que le remboursement est défini.
- Nouveau budget : l'exceptionnel se saisit et se prend sur l'épargne, et inversement.

**Rangement**

- Étiquettes dans « Voyages et projets », sans entrée propre dans le menu.
- Réglages de chaque compte dans « Comptes et banques ».

## Ce qui existe et ce qui manque

| Sujet               | Déjà là                                                                | À ajouter                                             |
| ------------------- | ---------------------------------------------------------------------- | ----------------------------------------------------- |
| Couleurs et briques | rôles dans `style.css`, `components/ui/`, page `/design`               | nouvelles valeurs, police, suppression des cartes     |
| Navigation          | `Navbar`, `AppTabBar`                                                  | menu latéral, menu « Plus » du téléphone              |
| Pointage            | `isPointed`, un par un et en lot (`PATCH /transactions/bulk`)          | page « À pointer » et son tri                         |
| Catégorie reconnue  | `proposeCategoryFromHistory`, `filing-suggestion`                      | dire pourquoi une opération est à regarder            |
| Remboursements      | demandes, règlements, `SingleSettlementModal`, `IncomeSettlementModal` | les mêmes gestes dans le volet                        |
| PDF                 | `usePdfExport`                                                         | choix des dépenses, message, aperçu                   |
| Budget              | `savingsTarget`, `referenceIncome`, réserve déduite                    | saisie de l'exceptionnel, qui modifie `savingsTarget` |
| Étiquettes          | familles, enveloppes, dates, analyses                                  | nouvelle présentation                                 |
| Comptes             | connexions, historiques, annulation                                    | regroupement sur une page                             |

Aucune migration n'est prévue. Si un lot en demande une, elle est signalée avant d'être écrite.
Les colonnes de couleur et d'icône restent en base : on cesse de les afficher, on ne supprime rien.

## Lots

Une branche par lot, testée et montrée avant la suivante. Aucun envoi sur `main` distant
sans accord de Richard.

### Lot 1 · Le socle

> Codé le 2 janvier 2027 sur `feat/visual-modernisation`, à valider. « À pointer » et « Analyse » entrent au menu avec leurs pages (lots 2 et 3). Les couleurs d'étiquettes et la génération d'icônes partent avec leurs pages.

- Variables de `style.css` : encre, surligneur, gris, états, clair et sombre.
- Archivo servie par l'app, sans appel à un service externe.
- Briques de `components/ui/` : bouton, champ, sélecteur segmenté, en-tête, ligne repliable, avis.
- Menu latéral, barre du téléphone et page « Plus ». Les adresses actuelles continuent de marcher.
- `DESIGN.md` réécrit ; `chartPalette.ts`, `stateTints.ts` et la page `/design` alignés.
- Entrées du menu sans page encore refaite : elles ouvrent la page actuelle.

Fini quand : toutes les pages s'affichent dans le nouveau thème, clair et sombre, à 390 et
1440 px, sans débordement, avec des textes à 4,5:1 au moins.

### Lot 2 · À pointer et Opérations

- Serveur : lecture des opérations non pointées, rangées par section, avec la raison de
  chaque « À regarder » : sans catégorie, catégorie incertaine, revenu qui peut solder une dette,
  achat à étaler, abonnement probable, dates d'une étiquette. Calculé à la lecture.
- « Reconnue » : la catégorie est celle que Richard a déjà donnée à ce marchand, et aucune raison ne s'applique.
- Serveur : le pointage en lot laisse de côté les dépenses au remboursement ouvert et dit combien.
- **Un seul volet d'opération**, partagé par les deux pages : compte, catégorie, remboursement
  ou règlement, étiquette, étalement, abonnement, note.
- **Dans Opérations, ce volet s'ouvre sur place, pour toute opération**, même ancienne ou déjà
  pointée : définir un remboursement, ou régler une dette avec un revenu, sans quitter la liste
  ni perdre les filtres. La maquette renvoie vers « À pointer » et n'ouvre pas les
  opérations déjà pointées des jours passés : sur ce point, le plan l'emporte.
- `TransactionsPage.vue` (3 311 lignes) est découpée au passage.

Fini quand : les parcours P3 et P4.1 à P4.3 de `user-journeys.md` se font sur les deux pages,
au clavier aussi, et qu'aucune action actuelle n'a disparu.

### Lot 3 · Accueil, Budget, Analyse

- Accueil ouvert sur ce qu'il reste à pointer, puis le budget et le mois.
- Analyse reprend le tableau de bord actuel, avec les réglages de lecture partagés.
- Budget : mois ou période, bâtons, comparaison, sous-catégories, « Aussi dans ce budget ».
- `BudgetPage.vue` (2 220 lignes) est découpée au passage.

Fini quand : chaque chiffre est égal à celui de l'app actuelle, à réglages égaux.

### Lot 4 · Remboursements, PDF, nouveau budget

- Page par personne, historique, annulation d'un règlement.
- Demande : dépenses à cocher, message, aperçu, PDF.
- Nouveau budget : dates libres, enveloppes, exceptionnel et épargne liés.

### Lot 5 · Voyages et projets, étiquettes, abonnements, tendances

- Voyages et projets regroupe l'analyse des familles et la gestion des étiquettes.
- Abonnements et Tendances reprennent les données actuelles.

### Lot 6 · Comptes et banques, Réglages

- Comptes et banques réunit `/accounts`, `/settings/accounts`, l'import et les deux historiques ;
  les anciennes adresses redirigent.
- À dessiner et à faire valider d'abord : guide Enable Banking, choix du compte après connexion,
  connexion et inscription, pages légales.

## À chaque lot

- Tests écrits avec le code : `pnpm --filter backend test`, `pnpm --filter frontend test`,
  puis `vue-tsc --build` et le lint.
- Contrôle visuel à 390 et 1440 px, clair et sombre, sur le compte de démonstration.
- Comparaison avec l'écran remplacé : toute action ou information perdue est listée à Richard.

## Risques

- **« Reconnues » trop large** : une erreur serait pointée en lot. Dans le doute, l'opération va dans « À regarder ».
- **Période mixte** : après le lot 1, les pages gardent leur ancienne mise en page dans le nouveau thème.
- **Chiffres** : le lot 3 change la présentation, jamais le calcul.
