import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { canOpen, ensureRole, expireSession, login, logout, useAccess, type Role } from './access'

function respond(body: unknown, status = 200) {
  const mock = vi.fn(async () => new Response(JSON.stringify(body), { status }))
  vi.stubGlobal('fetch', mock)
  return mock
}
/** Keadaan saat halaman baru dimuat dengan peran yang tersimpan di peramban. */
function reopen(role: Role | null) {
  expireSession()
  if (role) localStorage.setItem('pilah-v1-role', role)
  useAccess.setState({ role })
}

describe('akses admin dan tamu', () => {
  beforeEach(() => reopen(null))
  afterEach(() => vi.unstubAllGlobals())

  it('membatasi tamu pada halaman pemantauan', () => {
    for (const page of ['/', '/monitoring', '/riwayat/', '/analitik', '/notifikasi']) expect(canOpen('guest', page)).toBe(true)
    for (const page of ['/pengaturan', '/kontrol', '/perangkat', '/simulasi', '/tentang', '/users']) {
      expect(canOpen('guest', page)).toBe(false)
      expect(canOpen('admin', page)).toBe(true)
    }
    expect(canOpen(null, '/')).toBe(false)
  })

  it('memastikan sesi admin ke server saat halaman dimuat', async () => {
    const mock = respond({ admin: true })
    reopen('admin')
    expect(await ensureRole()).toBe('admin')
    expect(await ensureRole()).toBe('admin')
    expect(mock).toHaveBeenCalledTimes(1)
    respond({ admin: false })
    reopen('admin')
    expect(await ensureRole()).toBeNull()
    expect(localStorage.getItem('pilah-v1-role')).toBeNull()
  })

  it('menolak halaman admin tanpa melupakan sesi saat server tidak dapat dihubungi', async () => {
    respond({}, 500)
    reopen('admin')
    expect(await ensureRole()).toBeNull()
    expect(localStorage.getItem('pilah-v1-role')).toBe('admin')
  })

  it('hanya memberi peran admin jika login diterima, dan tetap login jika gagal keluar', async () => {
    respond({}, 401); expect(await login('admin', 'x')).toBe('wrong-credentials')
    respond({}, 503); expect(await login('admin', 'x')).toBe('not-configured')
    expect(useAccess.getState().role).toBeNull()
    respond({ admin: true }); expect(await login('admin', 'x')).toBe('ok')
    respond({}, 500); expect(await logout()).toBe(false)
    expect(useAccess.getState().role).toBe('admin')
    respond({ admin: false }); expect(await logout()).toBe(true)
    expect(useAccess.getState().role).toBeNull()
  })

  it('menampilkan salam perpisahan hanya jika berhasil keluar, sebelum halaman berganti', async () => {
    respond({ admin: true }); await login('admin', 'x')
    const farewell = vi.fn(async () => { expect(useAccess.getState().role).toBe('admin') })
    respond({}, 500); expect(await logout(farewell)).toBe(false)
    expect(farewell).not.toHaveBeenCalled()
    respond({ admin: false }); expect(await logout(farewell)).toBe(true)
    expect(farewell).toHaveBeenCalledTimes(1)
    expect(useAccess.getState().role).toBeNull()
  })
})
