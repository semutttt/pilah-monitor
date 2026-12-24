import { adminError } from './_admin.js'
import { deviceRef } from './_firebase.js'

/** Menghapus permanen seluruh riwayat pemilahan alat. Memerlukan PILAH_ADMIN_PASSWORD. */
export default {
  async fetch(request) {
    const reply = (body, status = 200) =>
      Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })

    if (request.method !== 'POST') return reply({ error: 'Gunakan POST' }, 405)
    const denied = adminError(request)
    if (denied) return reply({ error: denied.error }, denied.status)

    try {
      // resetAt memberi tahu semua peramban untuk membuang catatan sampai waktu ini
      const resetAt = Date.now()
      await deviceRef().update({ sorts: null, resetAt })
      return reply({ resetAt })
    } catch (error) {
      console.error('Firebase error:', error)
      return reply({ error: 'Gagal mengakses Firebase' }, 500)
    }
  },
}
