# Product

<!-- impeccable:product-schema 1 -->

<!-- Rédigé le 2026-12-30 depuis le repo (agent-os/product/, DESIGN.md, code), sans
     entretien. Les lignes marquées « (déduit) » restent à confirmer par Richard. -->

## Platform

web

## Users

- Des particuliers qui agrègent leurs comptes (export CSV Bankin, ou synchronisation
  bancaire Enable Banking) et veulent comprendre leurs dépenses.
- Usage au quotidien, sur téléphone comme sur ordinateur : vérifier et classer ses
  dernières opérations, lire le mois en cours, suivre son budget. (déduit)

## Product Purpose

Comprendre ses habitudes de dépense sans tableur : importer ou synchroniser ses
opérations, les classer, lire le mois, tenir un budget et suivre ce que des proches
doivent rembourser. Réussi quand la réponse se lit d'un coup d'œil, au calme. (déduit)

## Positioning

- Prise en charge directe de l'export CSV de Bankin.
- Deux lectures des mêmes chiffres : « Tout » et « Vie courante », qui met de côté
  l'exceptionnel (voyages, événements, projets).
- Remboursements rattachés aux opérations : une dépense avancée se lit nette de ce que
  la personne a rendu.

## Operating Context

- Écrans principaux : Dashboard, Transactions, Budget, Remboursements, Récurrences,
  Comptes, Étiquettes, Réglages.
- Transactions est l'écran de travail : recherche, filtres, catégorie, étiquette, note,
  demande de remboursement, sélection multiple.
- Développement : stack locale Podman et compte de démonstration
  (`./scripts/docker-start.sh --demo`).

## Capabilities and Constraints

- Vue 3, TypeScript, Tailwind v4, Pinia, ApexCharts ; API NestJS.
- Les calculs viennent de l'API et des composables : une retouche d'interface ne les
  change pas.
- L'épargne d'une période vaut revenus moins dépenses réelles, jamais les virements vers
  un livret.
- La fenêtre de dates de Transactions est indépendante de la période du Dashboard.
- Vocabulaire : opération ou transaction, enveloppe, épargne, exceptionnel, vie courante,
  demande et règlement de remboursement, récurrence.

## Brand Commitments

- Nom du dépôt : Bankin Analyzer ; nom affiché dans l'application : Finance Analyzer.
- Interface en français accentué, au vouvoiement.
- L'identité visuelle existante est à conserver : voir DESIGN.md.

## Evidence on Hand

- Jeu de démonstration : `backend/prisma/seed.mjs`.
- Page `/design` (développement) : les briques et leurs états.
- Aucun témoignage, chiffre d'usage ni étude utilisateur : ne pas en inventer.

## Product Principles

1. Le chiffre d'abord, le réglage ensuite.
2. Le texte dit l'état ; la couleur le double.
3. Une hausse n'est pas une faute, une baisse n'est pas une victoire.
4. Corriger une opération se fait sur place, sans perdre sa position dans la liste.
   (déduit)
5. Une erreur garde les données déjà là et propose de réessayer.

## Accessibility & Inclusion

- WCAG AA visé pour les contrastes ; aucun état porté par la seule couleur (1.4.1).
- Clavier : focus toujours visible. Tactile : zones de 44 px.
- `prefers-reduced-motion` respecté.
