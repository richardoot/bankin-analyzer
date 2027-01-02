/**
 * The product's menu, in the order of its use: what is opened every week,
 * in the month, from time to time, then the data itself. Drawn by SideNav
 * on a desk and by « Plus » (MoreMenu) on a phone.
 */
export interface NavLink {
  to: string
  label: string
  testId: string
}

export interface NavGroup {
  title: string
  links: readonly NavLink[]
}

export const NAV_GROUPS: readonly NavGroup[] = [
  {
    title: 'Chaque semaine',
    links: [
      { to: '/dashboard', label: 'Accueil', testId: 'nav-dashboard-link' },
      {
        to: '/transactions',
        label: 'Opérations',
        testId: 'nav-transactions-link',
      },
    ],
  },
  {
    title: 'Dans le mois',
    links: [
      { to: '/budget', label: 'Budget', testId: 'nav-budget-link' },
      {
        to: '/reimbursements',
        label: 'Remboursements',
        testId: 'nav-reimbursements-link',
      },
    ],
  },
  {
    title: 'De temps en temps',
    links: [
      {
        to: '/recurrences',
        label: 'Récurrences',
        testId: 'nav-recurrences-link',
      },
      { to: '/tags', label: 'Étiquettes', testId: 'nav-tags-link' },
      { to: '/trends', label: 'Tendances', testId: 'nav-trends-link' },
    ],
  },
  {
    title: 'Vos données',
    links: [
      {
        to: '/accounts',
        label: 'Comptes et banques',
        testId: 'nav-accounts-link',
      },
      { to: '/settings', label: 'Réglages', testId: 'nav-settings-link' },
    ],
  },
]

/** The pages an entry speaks for besides its own path. */
const ALSO_UNDER: Readonly<Record<string, readonly string[]>> = {
  // The CSV import and the histories feed those same accounts.
  '/accounts': ['/import', '/bank-sync'],
}

const isUnder = (path: string, root: string): boolean =>
  path === root || path.startsWith(`${root}/`)

/** True when a route path lives under a menu entry. */
export function isNavLinkActive(to: string, path: string): boolean {
  return [to, ...(ALSO_UNDER[to] ?? [])].some(root => isUnder(path, root))
}
