---
name: Bankin Analyzer
description: De l'encre sur du papier, un surligneur pour ce qui attend
colors:
  ink: '#15202b'
  ground: '#ffffff'
  side: '#f1f4f5'
  muted: '#54616d'
  rule: '#dce2e6'
  mark: '#ffe45c'
  over: '#ae3a0c'
  income: '#17663f'
colors-dark:
  ink: '#eef2f4'
  ground: '#10171e'
  side: '#18222b'
  muted: '#a3b0bb'
  rule: '#2c3944'
  mark: '#ffe45c'
  over: '#ff9f73'
  income: '#7ad6a6'
typography:
  family: Archivo Variable
rounded:
  control: '4px'
  card: '4px'
---

# Design System: Bankin Analyzer

## Overview

Application Vue 3 + Tailwind v4 d'analyse de dépenses. Direction choisie par Richard
le 2 janvier 2027 sur maquettes : « Encre et surligneur ». Un relevé bien composé,
en noir sur blanc, où la couleur ne sert qu'à dire quelque chose. Le plan des lots et
les écrans à venir sont dans `agent-os/product/visual-modernisation.md`.

Pas de nouvelle direction, police ni palette sans demande explicite de Richard.

**Quand deux sources se contredisent, la première de cette liste l'emporte :**

1. `frontend/src/style.css` : les jetons, clairs et sombres, et le rôle de chacun.
   `style.spec.ts` vérifie leurs contrastes (4,5:1 au moins).
2. `frontend/src/lib/stateTints.ts` : les états et les teintes des graphiques.
3. `frontend/src/components/ui/` : le code des briques.
4. La page `/design` (développement) : les briques et leurs états, à regarder avant
   de créer un écran.
5. `agent-os/product/visual-modernisation.md` : ce que les lots suivants changent.

`agent-os/product/design-system.md` est le cadrage de 2026 (bleu des données, vert des
actions, teintes par nature). Il ne décrit plus l'application : ne pas s'en servir pour
« corriger » un écran.

## Colors

- **L'encre** (`primary-*`, `gray-900`) : le texte, les chiffres, l'action et la
  sélection. Un bouton plein est `bg-primary-600 text-on-primary`, jamais `text-white` :
  l'échelle s'inverse en sombre.
- **Le surligneur** (`mark`, classe `highlight`) : ce qui attend une action, et la seule
  chose à voir d'un écran. Une ou deux fois par écran, jamais un bouton ni un décor.
  `debt-*` le décline pour un remboursement encore dû.
- **La rouille** (`amber`, `red`) : au-dessus, dépassé, exceptionnel, attention ; ce qui
  détruit ou échoue.
- **Le vert** (`green`, `teal`) : l'argent reçu, une dette réglée, une baisse sous
  l'habitude.
- **Les gris froids** : tout le reste. `blue` et `indigo` en portent les valeurs et
  gardent leur nom pour dire « information ».
- **Sombre** : page et carte `slate-900`, menu et champ `slate-800`, filet `slate-700`.

Un montant est à l'encre quelle que soit sa nature ; seul l'argent reçu d'une liste
d'opérations est vert. Un graphique a une teinte (`DATA_HUE`) ; l'état s'y ajoute par
`STATE_COLORS`. ApexCharts veut des hexadécimaux : passer par `chartHex`.

Hors des rôles : la couleur d'une étiquette, jusqu'à la refonte de sa page (lot 5).

## Typography

Archivo, servie par l'application (aucun service externe). Chiffres tabulaires partout.
Le grand chiffre d'un écran est étroit et gras : `font-figure`. L'échelle de titre vit
dans `PageHeader`, celle des petites légendes dans `SectionLabel`. Pas de capitales pour
une légende. Montants et dates passent par `lib/formatters.ts`.

Un lien est souligné : à l'encre, rien d'autre ne le dit.

## Layout

- `PageShell` et ses trois largeurs : `wide` (écrans denses), `default` (listes,
  réglages), `narrow` (lecture, formulaire seul).
- Pages connectées : menu latéral (`SideNav`) dès `lg`, barre d'onglets (`AppTabBar`) et
  page « Plus » (`MoreMenu`) en dessous. Les entrées viennent de `lib/navigation.ts`.
- Autres pages (vitrine, connexion, légal) : barre du haut (`Navbar`). Sa hauteur est
  `--top-bar-space`, celle des onglets `--tab-bar-space` : ne jamais écrire `4rem`.
- Vérifier chaque changement en 390, 820 et 1440 px, en clair et en sombre.

## Shapes

Angles de 4 px, filets de 1 px. Une carte est un cadre, sans ombre ; l'ombre est réservée
à ce qui flotte (menu, modale, message). `rounded-full` pour une pastille.

## Components

Chercher la brique dans `components/ui/` avant d'écrire un élément à la main :
`BaseButton`, `BaseIconButton`, `BaseCard`, `BaseField`, `BaseCheckbox`,
`BaseSwitchRow`, `BaseMenu`, `BaseModal`, `ConfirmDialog`, `SegmentedControl`,
`FilterChips`, `FilterDisclosure`, `InlineAlert`, `EmptyState`, `SkeletonBlock`. Icônes dans
`components/icons/`.

Un `<button>` brut reste légitime pour une ligne, une pastille ou une cellule
cliquable. Il porte alors un nom accessible, un focus visible et, au doigt, une zone
de 44 px (halo `pointer-coarse:before:`).

## Do's and Don'ts

- Tailwind dans le template, pas de bloc `<style>`.
- Interface en français accentué, au vouvoiement.
- Une erreur de chargement s'affiche avec « Réessayer » et garde les données déjà là.
- Une action destructrice passe par `ConfirmDialog`.
- Le texte dit l'état, la couleur le double.
- Une brique modifiée ou ajoutée se montre sur `/design` et garde sa spec à jour.
- Pas de dégradé, d'ombre ou d'animation pour décorer : l'écran sert à lire des
  chiffres.
- Pas d'emoji pour nommer une catégorie : son nom suffit.
