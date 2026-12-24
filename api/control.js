import { adminError } from './_admin.js'
import { activeControl, MAX_ANGLE, MIN_ANGLE, NEUTRAL_ANGLE } from './_control.js'
import { deviceRef } from './_firebase.js'

function parseCommand(body, now) {
  switch (body?.type) {
    case 'mode':
      return typeof body.automatic === 'boolean' ? { automatic: body.automatic, angle: NEUTRAL_ANGLE, updatedAt: now } : null
    case 'servo':
      return Number.isInteger(body.angle) && body.angle >= MIN_ANGLE && body.angle <= MAX_ANGLE
        ? { automatic: false, angle: body.angle, updatedAt: now }
        : null
    case 'restart':
      return { automatic: true, angle: NEUTRAL_ANGLE, updatedAt: now, restartAt: now }
    default:
      return null
  }
}

/** Menyimpan perintah untuk alat. ESP32 mengambilnya saat mengirim telemetri. Memerlukan PILAH_ADMIN_PASSWORD. */
export default {
  async fetch(request) {
    const reply = (body, status = 200) =>
      Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })

    if (request.method !== 'POST') return reply({ error: 'Gunakan POST' }, 405)
    const denied = adminError(request)
    if (denied) return reply({ error: denied.error }, denied.status)
    const command = parseCommand(await request.json().catch(() => null), Date.now())
    if (!command) return reply({ error: 'Perintah tidak valid' }, 400)

    try {
      const ref = deviceRef().child('control')
      await ref.update(command)
      return reply({ control: activeControl((await ref.get()).val()) })
    } catch (error) {
      console.error('Firebase error:', error)
      return reply({ error: 'Gagal mengakses Firebase' }, 500)
    }
  },
}
