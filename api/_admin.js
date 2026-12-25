import { createHash, createHmac, timingSafeEqual } from 'node:crypto'

const COOKIE = '__Host-pilah_session'
const SESSION_SECONDS = 7 * 24 * 60 * 60
const ADMIN_USERNAME = 'admin'

const digest = (text) => createHash('sha256').update(text).digest()
const same = (a, b) => timingSafeEqual(digest(a), digest(b))
/** Ditandatangani dengan kata sandi, jadi mengganti kata sandi langsung mengakhiri semua sesi. */
const sign = (expires, password) => createHmac('sha256', password).update(`pilah-admin.${expires}`).digest('hex')
const cookie = (value, maxAge) => `${COOKIE}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Strict`

export function credentialsMatch(username, password) {
  if (typeof username !== 'string' || typeof password !== 'string') return false
  return same(password, process.env.PILAH_ADMIN_PASSWORD) && username.trim().toLowerCase() === ADMIN_USERNAME
}

export function sessionCookie() {
  const expires = Date.now() + SESSION_SECONDS * 1000
  return cookie(`${expires}.${sign(expires, process.env.PILAH_ADMIN_PASSWORD)}`, SESSION_SECONDS)
}
export const clearedCookie = () => cookie('', 0)

/** Memeriksa sesi login admin. Mengembalikan null jika sah, atau galat beserta status HTTP-nya. */
export function adminError(request) {
  const password = process.env.PILAH_ADMIN_PASSWORD
  if (!password) return { error: 'PILAH_ADMIN_PASSWORD belum diatur', status: 503 }
  const session = (request.headers.get('cookie') ?? '').split(/;\s*/).find((entry) => entry.startsWith(`${COOKIE}=`))
  const [expires = '', signature = ''] = session?.slice(COOKIE.length + 1).split('.') ?? []
  if (!same(signature, sign(expires, password)) || !(Number(expires) > Date.now())) {
    return { error: 'Login admin diperlukan', status: 401 }
  }
  return null
}
