import { activeControl, encodeControl } from './_control.js'
import { deviceRef } from './_firebase.js'
import { noticeUpdates, offlineNotice } from './_notices.js'

/** Sama dengan JARAK_DETEKSI_CM pada kode Arduino Nano: ada sampah jika jarak DI BAWAH ini. */
const JARAK_DETEKSI_CM = 8
/** Kejadian (EVT) dari Nano. "-" berarti siaga, dan setiap ORGANIK/ANORGANIK adalah satu pemilahan. */
const SORT_EVENTS = ['ORGANIK', 'ANORGANIK']
const EVENTS = ['-', 'DETEKSI', ...SORT_EVENTS]
/** Batas jumlah pemilahan dalam satu respons. */
const MAX_SORTS = 10000
/** Batas jumlah notifikasi dalam satu respons. */
const MAX_NOTICES = 50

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
      const numKeys = ['raw', 's1', 's2', 's3', 'organik', 'anorganik', 'masuk', 'servo_active', 'angle']
      for (const key of numKeys) {
        if (isFiniteNumber(body[key])) reading[key] = body[key]
      }
      if (typeof body.kategori === 'string') reading.kategori = body.kategori
      if (typeof body.device_id === 'string') reading.device_id = body.device_id
      if (EVENTS.includes(body.event)) reading.event = body.event
      if (typeof body.event_id === 'string' && /^[\w-]{1,40}$/.test(body.event_id)) reading.event_id = body.event_id
      // Nano yang memutuskan jenis sampah, jadi keputusannya selalu dipakai
      if (SORT_EVENTS.includes(reading.event)) reading.kategori = reading.event

      // Field boolean opsional (jika suatu saat dikirim)
      const boolKeys = ['detected', 'ultrasonicIntake', 'sensor', 'arduino', 'esp32', 'uart', 'wifi', 'servo', 'automatic']
      for (const key of boolKeys) {
        if (typeof body[key] === 'boolean') reading[key] = body[key]
      }

      // Status deteksi mengikuti kejadian dari Nano; kode alat lama tidak mengirimnya, jadi dihitung dari s3/masuk
      if (reading.event !== undefined) reading.detected = reading.event !== '-'
      const masukCm = isFiniteNumber(reading.masuk) ? reading.masuk : reading.s3
      if (isFiniteNumber(masukCm)) {
        reading.ultrasonicIntake = masukCm >= 0
        if (reading.detected === undefined) {
          reading.detected = masukCm > 0 && masukCm < JARAK_DETEKSI_CM
        }
      }
    }

    try {
      const device = deviceRef()

      if (request.method === 'GET') {
        // ?since=<timestamp> menyertakan pemilahan sejak waktu itu; since=0 berarti seluruh riwayat
        // ?notices=<timestamp> menyertakan notifikasi sejak waktu itu
        const query = new URL(request.url, 'http://localhost').searchParams
        const since = query.get('since')
        const noticesSince = query.get('notices')
        for (const [name, value] of [['since', since], ['notices', noticesSince]]) {
          if (value !== null && !/^\d{1,13}$/.test(value)) return reply({ error: `${name} tidak valid` }, 400)
        }
        const newest = (name, from, limit) => from === null ? null
          : device.child(name).orderByKey().startAt(from.padStart(13, '0')).limitToLast(limit).get()
        const [latest, resetAt, control, sorts, notices] = await Promise.all([
          device.child('latest').get(),
          device.child('resetAt').get(),
          device.child('control').get(),
          newest('sorts', since, MAX_SORTS),
          newest('notices', noticesSince, MAX_NOTICES),
        ])
        const offline = offlineNotice(latest.val())
        return reply({
          // Peramban membandingkan waktu alat dengan jam server, karena jam peramban bisa meleset
          now: Date.now(), reading: latest.val(), resetAt: resetAt.val() ?? 0, control: activeControl(control.val()),
          ...(sorts && { sorts: Object.values(sorts.val() ?? {}) }),
          ...(notices && { notices: [...Object.values(notices.val() ?? {}), ...(offline ? [offline] : [])] }),
        })
      }

      // Kode alat lama tidak mengirim kejadian, jadi pemilahannya ditebak dari jarak sampah masuk
      const masuk = reading.masuk ?? reading.s3
      const sorted = reading.event !== undefined
        ? SORT_EVENTS.includes(reading.event)
        : reading.automatic !== false && masuk > 0 && masuk < JARAK_DETEKSI_CM
      const update = { latest: reading }
      if (sorted) {
        const sort = { timestamp: reading.timestamp, moisture: reading.moisture }
        for (const [key, value] of [['kategori', reading.kategori], ['organik', reading.organik ?? reading.s1], ['anorganik', reading.anorganik ?? reading.s2]]) {
          if (value !== undefined) sort[key] = value
        }
        update[`sorts/${reading.timestamp}`] = sort
      }
      // Gagal menyusun notifikasi juga tidak boleh menggagalkan kiriman
      try {
        const [previous, alerts, shared] = await Promise.all(['latest', 'alerts', 'settings'].map(async (name) => (await device.child(name).get()).val()))
        // ESP32 mengirim ulang jika jawaban sebelumnya tidak sampai; pemilahan yang sama tidak dicatat dua kali
        if (reading.event_id && previous?.event_id === reading.event_id) delete update[`sorts/${reading.timestamp}`]
        Object.assign(update, noticeUpdates({ reading, previous, alerts, settings: shared?.settings }))
      } catch (error) {
        console.error('Notifikasi gagal disusun:', error)
      }
      // Gagal membaca perintah tidak boleh menggagalkan kiriman, karena ESP32 akan mengirim ulang pemilahan yang sama
      const [perintah] = await Promise.all([
        device.child('control').get().then((control) => encodeControl(control.val())).catch(() => undefined),
        device.update(update),
      ])
      return reply({ reading, perintah })
    } catch (error) {
      console.error('Firebase error:', error)
      return reply({ error: 'Gagal mengakses Firebase' }, 500)
    }
  },
}
