---
name: Bankin Analyzer
description: Lire ses dépenses au quotidien, au calme, sur téléphone comme sur ordinateur
colors:
  primary: '#059669'
  primary-hover: '#047857'
  primary-focus: '#10b981'
  data: '#60a5fa'
  income-line: '#16a34a'
  state-under: '#14b8a6'
  state-over: '#f59e0b'
  state-neutral: '#9ca3af'
rounded:
  control: '8px'
  card: '12px'
  card-raised: '16px'
---

# Design System: Bankin Analyzer

## Overview

Application Vue 3 + Tailwind v4 d'analyse de dépenses. Le système existe et il est
outillé : on l'affine, on ne le remplace pas. Pas de nouvelle direction visuelle, de
nouvelle police ni de nouvelle palette sans demande explicite de Richard.

**Quand deux sources se contredisent, la première de cette liste l'emporte :**

1. `frontend/src/lib/stateTints.ts` et sa spec, pour les chiffres et les états du
   tableau de bord et du budget.
2. `agent-os/product/design-system.md`, **section 5.5 seulement** (règles des 24 et
   25 octobre 2026, exceptions décidées par Richard comprises).
3. `frontend/src/style.css` : rôles des couleurs, partout ailleurs.
4. `frontend/src/components/ui/` : le code des briques.
5. La page `/design` (développement) : les briques et leurs états, à regarder avant
   de créer un écran.

Le reste de `design-system.md` est le cadrage de départ. Il ne décrit plus
l'application (Inter, barre latérale, PrimeVue, bleu des liens, fonds sombres).
Ne pas s'en servir pour « corriger » un écran.

## Colors

Une teinte a un sens, jamais un rôle décoratif.

- **Action et sélection** : `primary-*` (plein 600, survol 700, texte 700 en clair et
  400 en sombre, focus `ring-primary-500`).
- **Danger** : `red`, pour ce qui détruit et pour les erreurs.
- **Donnée positive** : `green`, jamais une action.
- **Avertissement et exceptionnel** : `amber`. **Dette** : `debt-*`.
- **Référence** : `indigo`. **Information** : `blue`. **Tout le reste** : `gray`.
- **Sombre** : page `slate-800`, carte `slate-900`, champ ou panneau imbriqué
  `slate-800`, bordure `slate-700`.

### Tableau de bord et budget

- Un écart se dit en trois teintes : teal (sous), ambre (au-dessus ou dépassé), gris
  (neutre). **Jamais de rouge sur une donnée**, bien que le commentaire de
  `style.css` dise encore qu'un dépassement est rouge partout.
- Les montants des tuiles portent leur nature, via `NATURE_FIGURE_CLASSES` : bleu
  (dépense), vert (revenu), violet (épargne). Ce violet est voulu.
- Les autres chiffres sont à l'encre du texte.

## Typography

Pile système de Tailwind, aucune police chargée. L'échelle de titre vit dans
`PageHeader`, celle des petites capitales dans `SectionLabel`. Montants et dates
passent par `lib/formatters.ts`.

## Layout

- `PageShell` et ses trois largeurs : `wide` (écrans denses), `default` (listes,
  réglages), `narrow` (lecture, formulaire seul).
- Sous `lg`, barre d'onglets basse (`AppTabBar`) ; au-dessus, navbar complète.
- Vérifier chaque changement en 390, 820 et 1440 px, en clair et en sombre.

## Shapes

`rounded-lg` pour un contrôle, `rounded-xl` pour une carte, `rounded-2xl` pour une
carte `raised`, `rounded-full` pour une pastille.

## Components

Chercher la brique dans `components/ui/` avant d'écrire un élément à la main :
`BaseButton`, `BaseIconButton`, `BaseCard`, `BaseField`, `BaseCheckbox`,
`BaseSwitchRow`, `BaseMenu`, `BaseModal`, `ConfirmDialog`, `SegmentedControl`,
`FilterChips`, `InlineAlert`, `EmptyState`, `SkeletonBlock`. Icônes dans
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
