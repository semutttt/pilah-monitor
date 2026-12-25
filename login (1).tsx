import { z } from 'zod'
import { createFileRoute, redirect } from '@tanstack/react-router'
import { ensureRole } from '@/features/pilah/access'
import { LoginPage } from '@/features/pilah/login'

const searchSchema = z.object({
  // Hanya halaman di aplikasi ini, bukan alamat situs lain
  redirect: z.string().regex(/^\/[a-z-]+\/?$/).optional().catch(undefined),
})

export const Route = createFileRoute('/login')({
  validateSearch: searchSchema,
  beforeLoad: async () => {
    if (await ensureRole() === 'admin') throw redirect({ to: '/' })
  },
  component: LoginPage,
})
