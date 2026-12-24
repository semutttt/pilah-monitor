import { deviceRef } from './_firebase.js'

/** Sama dengan JARAK_DETEKSI_CM pada kode Arduino Nano: jarak 1-15 cm berarti Nano memilah sampah. */
const JARAK_DETEKSI_CM = 15
/** Batas jumlah pemilahan dalam satu respons. */
const MAX_SORTS = 10000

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
      const boolKeys = ['detected', 'ultrasonicIntake', 'sensor', 'arduino', 'esp32', 'uart', 'wifi', 'servo', 'automatic']
      for (const key of boolKeys) {
        if (typeof body[key] === 'boolean') reading[key] = body[key]
      }

      // Hitung status deteksi sampah masuk dari s3/masuk
      const masukCm = isFiniteNumber(reading.masuk) ? reading.masuk : reading.s3
      if (isFiniteNumber(masukCm)) {
        reading.ultrasonicIntake = masukCm >= 0
        if (reading.detected === undefined) {
          reading.detected = masukCm > 0 && masukCm <= JARAK_DETEKSI_CM
        }
      }
    }

    try {
      const device = deviceRef()

      if (request.method === 'GET') {
        // ?since=<timestamp> menyertakan pemilahan sejak waktu itu; since=0 berarti seluruh riwayat
        const since = new URL(request.url, 'http://localhost').searchParams.get('since')
        if (since !== null && !/^\d{1,13}$/.test(since)) return reply({ error: 'since tidak valid' }, 400)
        const [latest, resetAt, sorts] = await Promise.all([
          device.child('latest').get(),
          device.child('resetAt').get(),
          since === null ? null : device.child('sorts').orderByKey().startAt(since.padStart(13, '0')).limitToLast(MAX_SORTS).get(),
        ])
        return reply({ reading: latest.val(), resetAt: resetAt.val() ?? 0, ...(sorts && { sorts: Object.values(sorts.val() ?? {}) }) })
      }

      // Nano selalu memilah saat sampah berjarak 1-15 cm, jadi bacaan seperti itu dicatat sebagai satu pemilahan
      const masuk = reading.masuk ?? reading.s3
      const update = { latest: reading }
      if (masuk > 0 && masuk <= JARAK_DETEKSI_CM) {
        const sort = { timestamp: reading.timestamp, moisture: reading.moisture }
        for (const [key, value] of [['kategori', reading.kategori], ['organik', reading.organik ?? reading.s1], ['anorganik', reading.anorganik ?? reading.s2]]) {
          if (value !== undefined) sort[key] = value
        }
        update[`sorts/${reading.timestamp}`] = sort
      }
      await device.update(update)
      return reply({ reading })
    } catch (error) {
      console.error('Firebase error:', error)
      return reply({ error: 'Gagal mengakses Firebase' }, 500)
    }
  },
}
