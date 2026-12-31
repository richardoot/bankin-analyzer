# Parcours utilisateur

Carte dressée le 2026-12-31 depuis le code (routes, liens et actions de chaque écran).
Aucune mesure d'usage n'existe : la fréquence et la priorité sont des hypothèses, tirées
de `PRODUCT.md` (« vérifier et classer ses dernières opérations, lire le mois en cours,
suivre son budget »).

Les huit parcours principaux, P1 à P8, sont analysés et améliorés un par un. Les
variantes d'un même but restent dans le même parcours.

## P1 · Arriver et ouvrir son compte

But : comprendre ce que fait l'application, y entrer, savoir quoi faire ensuite.
Fréquence : une fois, puis la connexion.

- P1.1 Découvrir : `/` → S'inscrire ou Se connecter.
- P1.2 Créer un compte par e-mail : `/login?signup=true` → `/email-confirmation` → connexion.
- P1.3 Entrer avec Google.
- P1.4 Se connecter, puis revenir à la page demandée (`?redirect=`).
- P1.5 Mot de passe oublié : `/forgot-password` → e-mail → `/reset-password` → Dashboard.
- P1.6 Première visite sans donnée : Dashboard vide → connecter une banque ou importer un CSV.

## P2 · Alimenter l'application

But : avoir des opérations à jour sans y penser. Fréquence : hebdomadaire.

- P2.1 Connecter une banque : `/settings/accounts` → identifiants Enable Banking → banque →
  autorisation → `/bank-callback` → créer chaque compte, ou le relier à un compte existant.
- P2.2 Synchroniser : `/accounts` → une banque, ou « Tout synchroniser ».
- P2.3 Renouveler un consentement expiré.
- P2.4 Importer un CSV Bankin : `/import` → aperçu (compte inconnu : lequel est-ce ?) → doublons → `/import/recap/:id` → opérations.
- P2.5 Annuler : historique des imports, historique des synchronisations.
- P2.6 Régler un compte : renommer, compte joint, réaffecter, supprimer.

## P3 · Trier ses opérations

But : que chaque opération soit juste. Fréquence : plusieurs fois par semaine ; c'est
l'écran de travail. Tout se passe sur `/transactions`.

- P3.1 Classer les dernières opérations, une par une.
- P3.2 Retrouver une opération : recherche, filtres, tri, pages.
- P3.3 Pointer.
- P3.4 Agir sur plusieurs : sélection multiple → pointer, dépointer, changer de catégorie.
- P3.5 Annoter et étiqueter.
- P3.6 Étaler un achat durable sur plusieurs mois.

## P4 · Se faire rembourser

But : savoir qui doit quoi, et solder. Fréquence : mensuelle.

- P4.1 Demander : dépense → « Assigner » → personne (à créer au besoin) et part.
- P4.2 Solder depuis le virement reçu : revenu → « Régler {personne} ».
- P4.3 Solder depuis la dépense : dette ouverte → « Régler ».
- P4.4 Solder depuis `/reimbursements` : personne → « Enregistrer un règlement ».
- P4.5 Envoyer le détail à la personne : Export PDF.
- P4.6 Revenir en arrière : historique → détail → annuler le règlement.
- P4.7 Tenir la liste des personnes.

## P5 · Comprendre son mois

But : lire où en est le mois et pourquoi. Fréquence : plusieurs fois par semaine.

- P5.1 Lire le mois en cours : `/dashboard`.
- P5.2 Chercher où part l'argent : catégorie dépliée → opérations.
- P5.3 Lire ce qui change : carte du Dashboard → `/trends` → opérations.
- P5.4 Changer de lecture (« Tout » ou « Vie courante ») et de période.
- P5.5 Vider « À faire » : chaque ligne mène à l'écran qui la règle.

## P6 · Tenir un budget

But : décider de ses enveloppes, puis savoir s'il reste de la marge. Fréquence : création
une à deux fois par an, lecture hebdomadaire. Tout se passe sur `/budget`.

- P6.1 Créer : période → base de départ → enveloppes et épargne.
- P6.2 Suivre le mois : ce qui reste, ce qui dépasse → opérations.
- P6.3 Ajuster ses enveloppes en cours de route, sans perdre une saisie.
- P6.4 Finir un plan et créer le suivant ; relire les anciens.

## P7 · Garder la main sur ses abonnements

But : connaître ses charges fixes, repérer l'inutile. Fréquence : mensuelle.

- P7.1 Passer en revue : `/recurrences`, « En cours » puis « Terminés ».
- P7.2 Trancher une détection : confirmer ou écarter, rétablir, oublier.
- P7.3 Suivre une charge non détectée depuis Transactions, ou la rattacher.
- P7.4 Renommer, détacher une ligne, voir les opérations d'une série.

## P8 · Mesurer un événement ou un projet

But : savoir ce qu'un voyage ou des travaux ont coûté. Fréquence : quelques fois par an.

- P8.1 Créer une étiquette, ses dates, son enveloppe, sa famille : `/tags`.
- P8.2 Rattacher des opérations : depuis Transactions, ou les retirer depuis l'analyse.
- P8.3 Lire le coût réel d'un événement : `/tags/:id`.
- P8.4 Comparer les éditions et les années d'une famille : `/tags/families/:id`.

## Parcours secondaires

Rares ou d'administration ; repris après les huit principaux.

- S1 Tenir ses catégories (`/settings/categories`) : catégories fixes ; ouvrir une ligne →
  « Vos sous-catégories » → ajouter (nom, nature, rythme) ou supprimer (transactions
  reclassées dans « Autre ») ; générer les icônes manquantes. Renommer et supprimer une
  catégorie : seulement celles d'avant le catalogue.
- S2 Migrer d'anciennes catégories vers le catalogue (`/settings/categories/migration`) : bandeau →
  une catégorie → une destination par ligne (proposée, choix gardés) → aperçu, sans retour possible →
  bilan, puis la suivante.
- S3 Régler l'application : `/settings/general` → thème (ce navigateur ; aussi dans la barre du
  haut), import des catégories (le compte, prochains imports de fichier).
- S4 Son profil : menu du compte → se déconnecter (retour à `/`), ou `/profile` → « Supprimer mon
  compte… » → taper SUPPRIMER → la page dit ce qui est effacé, ou pourquoi rien ne l'est.
- S5 Donner ou refuser à une application extérieure l'accès à son compte, en lecture et en
  écriture (`/oauth/consent`) : se connecter au besoin → lire qui demande, quoi, et où l'on
  est renvoyé → autoriser ou refuser → retour à l'application.
- S6 Lire les pages légales, sans compte, depuis le pied de page : ce qui est enregistré, qui le
  reçoit, comment l'effacer (`/privacy`, `/terms`). Un traitement qui change se corrige là aussi.

## Passages d'un parcours à l'autre

Ce sont les endroits où l'on se perd le plus facilement.

- P1.6 → P2 : de l'écran vide à la première donnée.
- P2 → P3 : des opérations arrivées aux opérations à classer.
- P5, P6, P7, P8 → P3 : d'un chiffre à ses opérations, puis retour au même endroit.
- P3 → P4 : d'un virement reçu à la dette qu'il solde.
- P3 → P7 et P8 : d'une ligne à sa série ou à son événement.
