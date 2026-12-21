import { cert, getApps, initializeApp } from 'firebase-admin/app'
import { getDatabase } from 'firebase-admin/database'

const isFiniteInRange = (val, min, max) =>
  typeof val === 'number' && Number.isFinite(val) && val >= min && val <= max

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

      // Wajibkan moisture jika dikirim; atau jika ingin tetap wajib hapus kondisi !== undefined
      if (body.moisture !== undefined && !isFiniteInRange(body.moisture, 0, 100)) {
        return reply({ error: 'moisture harus berupa angka 0 sampai 100' }, 400)
      }

      reading = { timestamp: Date.now() }

      // Angka (sensor & posisi)
      if (isFiniteInRange(body.moisture, 0, 100)) reading.moisture = body.moisture
      if (isFiniteInRange(body.organic, 0, 100)) reading.organic = body.organic
      if (isFiniteInRange(body.inorganic, 0, 100)) reading.inorganic = body.inorganic
      if (isFiniteInRange(body.angle, 0, 180)) reading.angle = body.angle
      if (isFiniteInRange(body.intakeDistance, 0, 500)) reading.intakeDistance = body.intakeDistance

      // Status koneksi & aktuator (boolean)
      const boolKeys = [
        'detected',
        'ultrasonicIntake',
        'sensor',
        'arduino',
        'esp32',
        'uart',
        'wifi',
        'servo',
        'led',
        'buzzer',
        'automatic',
      ]
      for (const key of boolKeys) {
        if (typeof body[key] === 'boolean') reading[key] = body[key]
      }

      // Kalau ESP32 tidak mengirim detected tapi mengirim intakeDistance, hitung otomatis
      if (reading.detected === undefined && reading.intakeDistance !== undefined) {
        reading.detected = reading.intakeDistance > 0 && reading.intakeDistance <= 15
      }
      // Kalau ESP32 tidak mengirim ultrasonicIntake tapi ada jarak/deteksi, tandai aktif
      if (
        reading.ultrasonicIntake === undefined &&
        (reading.intakeDistance !== undefined || reading.detected !== undefined)
      ) {
        reading.ultrasonicIntake = true
      }

      // Minimal harus ada 1 data selain timestamp
      if (Object.keys(reading).length <= 1) {
        return reply({ error: 'Minimal kirim moisture atau status perangkat' }, 400)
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
