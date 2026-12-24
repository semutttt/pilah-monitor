import { createHash, timingSafeEqual } from 'node:crypto'
import { deviceRef } from './_firebase.js'

const numberRanges = {
  threshold: [1, 99], dry: [0, 99], wet: [1, 100],
  depthOrganic: [5, 300], depthInorganic: [5, 300], warningLevel: [1, 99],
}
const digest = (text) => createHash('sha256').update(text).digest()

function parseSettings(body) {
  if (!body || typeof body !== 'object') return null
  const settings = {}
  for (const [key, [min, max]] of Object.entries(numberRanges)) {
    if (!Number.isFinite(body[key]) || body[key] < min || body[key] > max) return null
    settings[key] = body[key]
  }
  for (const key of ['appName', 'operator']) {
    const text = typeof body[key] === 'string' ? body[key].trim() : ''
    if (!text || text.length > 38) return null
    settings[key] = text
  }
  if (settings.wet <= settings.dry || !['simulation', 'real'].includes(body.mode)) return null
  return { ...settings, mode: body.mode }
}

/** Pengaturan bersama untuk semua peramban. Siapa pun dapat membaca; menyimpan memerlukan PILAH_ADMIN_PASSWORD. */
export default {
  async fetch(request) {
    const reply = (body, status = 200) =>
      Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })

    if (!['GET', 'PUT'].includes(request.method)) {
      return reply({ error: 'Gunakan GET atau PUT' }, 405)
    }

    let shared = null
    if (request.method === 'PUT') {
      const password = process.env.PILAH_ADMIN_PASSWORD
      if (!password) return reply({ error: 'PILAH_ADMIN_PASSWORD belum diatur' }, 503)
      if (!timingSafeEqual(digest(request.headers.get('authorization') ?? ''), digest(`Bearer ${encodeURIComponent(password)}`))) {
        return reply({ error: 'Kata sandi salah' }, 401)
      }
      const settings = parseSettings(await request.json().catch(() => null))
      if (!settings) return reply({ error: 'Pengaturan tidak valid' }, 400)
      shared = { settings, updatedAt: Date.now() }
    }

    try {
      const ref = deviceRef().child('settings')
      if (shared) await ref.set(shared)
      else shared = (await ref.get()).val()
      return reply({ shared })
    } catch (error) {
      console.error('Firebase error:', error)
      return reply({ error: 'Gagal mengakses Firebase' }, 500)
    }
  },
}
