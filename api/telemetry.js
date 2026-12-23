import { cert, getApps, initializeApp } from 'firebase-admin/app'
import { getDatabase } from 'firebase-admin/database'

const isFiniteNumber = (val) => typeof val === 'number' && Number.isFinite(val)

export default {
  async fetch(request) {
    const headers = { 'Cache-Control': 'no-store' }
    const reply = (body, status = 200) =>
      Response.json(body, { status, headers })

    if (!['GET', 'POST'].includes(request.method)) {
      return reply({ error: 'Gunakan GET atau POST' }, 405)
    }

    let reading = null
    if (request.method === 'POST') {
      const token = process.env.PILAH_DEVICE_TOKEN
      if (!token || request.headers.get('authorization') !== `Bearer ${token}`) {
        return reply({ error: 'Akses ditolak' }, 401)
      }

      const body = await request.json().catch(() => null)
      if (!body || typeof body !== 'object') {
        return reply({ error: 'Payload JSON tidak valid' }, 400)
      }

      if (!isFiniteNumber(body.moisture) || body.moisture < 0 || body.moisture > 100) {
        return reply({ error: 'moisture harus berupa angka 0 sampai 100' }, 400)
      }

      reading = {
        moisture: body.moisture,
        timestamp: Date.now(),
      }

      // Simpan semua data ultrasonik & info tambahan dari ESP32
      const numKeys = ['raw', 's1', 's2', 's3', 'organik', 'anorganik', 'masuk', 'servo_active']
      for (const key of numKeys) {
        if (isFiniteNumber(body[key])) reading[key] = body[key]
      }
      if (typeof body.kategori === 'string') reading.kategori = body.kategori
      if (typeof body.device_id === 'string') reading.device_id = body.device_id

      // Field boolean opsional (jika suatu saat dikirim)
      const boolKeys = ['detected', 'ultrasonicIntake', 'sensor', 'arduino', 'esp32', 'uart', 'wifi', 'servo', 'led', 'buzzer', 'automatic']
      for (const key of boolKeys) {
        if (typeof body[key] === 'boolean') reading[key] = body[key]
      }

      // Hitung status deteksi sampah masuk dari s3/masuk
      const masukCm = isFiniteNumber(reading.masuk) ? reading.masuk : reading.s3
      if (isFiniteNumber(masukCm)) {
        reading.ultrasonicIntake = masukCm >= 0
        if (reading.detected === undefined) {
          reading.detected = masukCm > 0 && masukCm <= 15
        }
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

      await latest.set(reading)
      return reply({ reading })
    } catch (error) {
      console.error('Firebase error:', error)
      return reply({ error: 'Gagal mengakses Firebase' }, 500)
    }
  },
}
