import { createFileRoute, redirect } from '@tanstack/react-router'
import { canOpen, ensureRole } from '@/features/pilah/access'
import { PilahLayout } from '@/features/pilah/layout'

export const Route = createFileRoute('/_authenticated')({
  beforeLoad: async ({ location }) => {
    if (canOpen(await ensureRole(), location.pathname)) return
    throw redirect({ to: '/login', search: location.pathname === '/' ? {} : { redirect: location.pathname } })
  },
  component: PilahLayout,
})
