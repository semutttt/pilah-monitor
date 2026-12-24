import { createHash, timingSafeEqual } from 'node:crypto'

const digest = (text) => createHash('sha256').update(text).digest()

/** Memeriksa PILAH_ADMIN_PASSWORD. Mengembalikan null jika benar, atau galat beserta status HTTP-nya. */
export function adminError(request) {
  const password = process.env.PILAH_ADMIN_PASSWORD
  if (!password) return { error: 'PILAH_ADMIN_PASSWORD belum diatur', status: 503 }
  const given = request.headers.get('authorization') ?? ''
  if (!timingSafeEqual(digest(given), digest(`Bearer ${encodeURIComponent(password)}`))) {
    return { error: 'Kata sandi salah', status: 401 }
  }
  return null
}
