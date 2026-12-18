import { lazy } from 'react'

export const WHAT_IF_ENTRIES = [
  {
    key: 'what-if',
    workspace: 'expert',
    feature: 'whatIf',
    labelKey: 'whatIf.nav',
    Component: lazy(() => import('./WhatIfPage.jsx')),
    ownTitle: true,
    permission: { key: 'read' },
  },
]
