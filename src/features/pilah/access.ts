import { toast } from 'sonner'
import { create } from 'zustand'

export type Role = 'admin' | 'guest'
export type LoginResult = 'ok' | 'wrong-credentials' | 'not-configured' | 'failed'

export const SESSION_API_URL = 'https://pilah-monitor.vercel.app/api/session'
/** Halaman yang boleh dibuka tamu. Semua halaman lain memerlukan login admin. */
const guestPages = ['/', '/monitoring', '/riwayat', '/analitik', '/notifikasi']
const storageKey = 'pilah-v1-role'

export const canOpen = (role: Role | null, pathname: string) =>
  role === 'admin' || (role === 'guest' && guestPages.includes(pathname.replace(/\/+$/, '') || '/'))

function savedRole(): Role | null {
  try {
    const saved = localStorage.getItem(storageKey)
    return saved === 'admin' || saved === 'guest' ? saved : null
  } catch {
    return null
  }
}

/** Peran hanya menentukan tampilan. API memeriksa sendiri sesi admin untuk setiap perubahan. */
export const useAccess = create<{
  role: Role | null
  /** Baru saja masuk, dan sambutan masih tampil. */
  entering: boolean
  /** Baru saja keluar, dan salam perpisahan masih tampil. */
  leaving: boolean
}>(() => ({ role: savedRole(), entering: false, leaving: false }))

/** Peran admin dari penyimpanan peramban harus dipastikan ke server sekali setiap halaman dimuat. */
let verified = false

function setRole(role: Role | null) {
  verified = role === 'admin'
  useAccess.setState({ role })
  try {
    if (role) localStorage.setItem(storageKey, role)
    else localStorage.removeItem(storageKey)
  } catch {
    // Peran tetap berlaku selama sesi ini
  }
}

export async function ensureRole(): Promise<Role | null> {
  const { role } = useAccess.getState()
  if (role !== 'admin' || verified) return role
  try {
    const response = await fetch(SESSION_API_URL, { cache: 'no-store' })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const { admin } = await response.json() as { admin: boolean }
    setRole(admin ? 'admin' : null)
  } catch {
    // Peran tersimpan dibiarkan, sehingga sesi pulih saat halaman dimuat ulang setelah server dapat dihubungi
    useAccess.setState({ role: null })
  }
  return useAccess.getState().role
}

function enter(role: Role) {
  setRole(role)
  useAccess.setState({ entering: true })
}

export const enterAsGuest = () => enter('guest')

export async function login(username: string, password: string): Promise<LoginResult> {
  try {
    const response = await fetch(SESSION_API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
    })
    if (response.status === 401) return 'wrong-credentials'
    if (response.status === 503) return 'not-configured'
    if (!response.ok) return 'failed'
    enter('admin')
    return 'ok'
  } catch {
    return 'failed'
  }
}

/**
 * Mengembalikan false jika server tidak dapat dihubungi, karena sesi di sana masih berlaku.
 * `farewell` ditunggu setelah sesi ditutup, agar halaman tertutup animasi sebelum berganti.
 */
export async function logout(farewell?: () => Promise<void>) {
  try {
    const response = await fetch(SESSION_API_URL, { method: 'DELETE' })
    if (!response.ok) return false
    await farewell?.()
    setRole(null)
    return true
  } catch {
    return false
  }
}

export function expireSession() {
  setRole(null)
  toast.error('Sesi admin berakhir. Silakan login lagi.')
}
