import { adminError, clearedCookie, credentialsMatch, sessionCookie } from './_admin.js'

/** Jeda setelah login gagal, untuk memperlambat percobaan menebak kata sandi. */
const FAILURE_DELAY_MS = 1000

/** Sesi admin: GET memeriksa, POST login, DELETE keluar. */
export default {
  async fetch(request) {
    const reply = (body, status = 200, cookie) =>
      Response.json(body, { status, headers: { 'Cache-Control': 'no-store', ...(cookie && { 'Set-Cookie': cookie }) } })

    switch (request.method) {
      case 'GET':
        return reply({ admin: adminError(request) === null })
      case 'POST': {
        if (!process.env.PILAH_ADMIN_PASSWORD) return reply({ error: 'PILAH_ADMIN_PASSWORD belum diatur' }, 503)
        const body = await request.json().catch(() => null)
        if (!credentialsMatch(body?.username, body?.password)) {
          await new Promise((resolve) => setTimeout(resolve, FAILURE_DELAY_MS))
          return reply({ error: 'Username atau kata sandi salah' }, 401)
        }
        return reply({ admin: true }, 200, sessionCookie())
      }
      case 'DELETE':
        return reply({ admin: false }, 200, clearedCookie())
      default:
        return reply({ error: 'Gunakan GET, POST, atau DELETE' }, 405)
    }
  },
}
