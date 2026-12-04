import { cert, getApps, initializeApp } from 'firebase-admin/app'
import { getDatabase } from 'firebase-admin/database'

export default {
  async fetch(request) {
    const headers = { 'Cache-Control': 'no-store' }
    const reply = (body, status = 200) =>
      Response.json(body, { status, headers })

    if (!['GET', 'POST'].includes(request.method)) {
      return reply({ error: 'Gunakan GET atau POST' }, 405)
    }

    let moisture
    if (request.method === 'POST') {
      const token = process.env.PILAH_DEVICE_TOKEN
      if (!token || request.headers.get('authorization') !== `Bearer ${token}`) {
        return reply({ error: 'Akses ditolak' }, 401)
      }

      const body = await request.json().catch(() => null)
      moisture = body?.moisture
      if (!Number.isFinite(moisture) || moisture < 0 || moisture > 100) {
        return reply({ error: 'moisture harus berupa angka 0 sampai 100' }, 400)
      }
    }

    try {
      const app = getApps()[0] ?? initializeApp({
        credential: cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON)),
        databaseURL: process.env.FIREBASE_DATABASE_URL,
      })
      const latest = getDatabase(app).ref('devices/PILAH-001/latest')

      if (request.method === 'GET') {
        const snapshot = await latest.get()
        return reply({ reading: snapshot.val() })
      }

      const reading = { moisture, timestamp: Date.now() }
      await latest.set(reading)
      return reply({ reading })
    } catch {
      return reply({ error: 'Gagal mengakses Firebase' }, 500)
    }
  },
}
