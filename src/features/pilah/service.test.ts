import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { unzipSync, strFromU8 } from 'fflate'
import { exportHistory, exportReport } from './report'
import { useFestive } from './festive'
import { activeHistory, activeNotices, filterHistory, summarize, usePilah } from './service'

const range = { period: 'week' as const, start: '', end: '' }
const initial = usePilah.getState()
let clock = 0
/** Pemilahan seperti yang disimpan API di Firebase. */
const sort = (moisture: number, extra = {}) => ({
  timestamp: Date.now() - 10000 + clock++, moisture, kategori: moisture > 70 ? 'ORGANIK' : 'ANORGANIK', organik: 10, anorganik: -1, ...extra,
})
const live = { anorganik: 386, detected: false, device_id: 'PILAH-001', kategori: 'ANORGANIK', masuk: 388, moisture: 70, organik: 23, raw: 515, s1: 23, s2: 386, s3: 388, servo_active: 1, ultrasonicIntake: true }
function respond(body: unknown, status = 200) {
  const mock = vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify(body), { status }))
  vi.stubGlobal('fetch', mock)
  return mock
}
async function sync(sorts: unknown[] = [], reading: unknown = null) {
  const mock = respond({ reading, sorts })
  await usePilah.getState().syncRealTelemetry()
  return mock.mock.calls[0][0]
}
async function exported(run: () => void) {
  let blob: Blob | undefined
  let name = ''
  vi.spyOn(URL, 'createObjectURL').mockImplementation((value) => { blob = value as Blob; return 'blob:test' })
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { name = this.download })
  run()
  const files = unzipSync(new Uint8Array(await blob!.arrayBuffer()))
  return { name, text: Object.values(files).map((file) => strFromU8(file)).join('\n') }
}

describe('pencatatan perangkat fisik', () => {
  beforeEach(() => {
    localStorage.clear()
    usePilah.setState({ ...initial, realHistory: [], settings: { ...initial.settings, mode: 'real' } })
  })
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals() })

  it('menampilkan riwayat dari Firebase tanpa duplikat, walau alat sedang offline', async () => {
    const first = sort(71)
    expect(await sync([first])).toMatch(/\?since=0&notices=0$/)
    const url = await sync([first, sort(70)])
    expect(url).toMatch(new RegExp(`since=${first.timestamp - 60000}&`))
    expect(usePilah.getState().realOnline).toBe(false)
    expect(usePilah.getState().realHistory.map(({ waste, servo, organic, inorganic }) => ({ waste, servo, organic, inorganic }))).toEqual([
      { waste: 'inorganic', servo: 135, organic: 50, inorganic: null },
      { waste: 'organic', servo: 45, organic: 50, inorganic: null },
    ])
  })

  it('mempertahankan catatan lama di peramban ini', async () => {
    const old = { id: 'ALT-LAMA', timestamp: Date.now() - 864e5, waste: 'inorganic', moisture: 20, success: true, servo: 135, organic: 0, inorganic: 80, available: 100 }
    localStorage.setItem('pilah-v1-realHistory', JSON.stringify([old]))
    await sync([sort(80)])
    expect(usePilah.getState().realHistory).toHaveLength(2)
    expect(usePilah.getState().realHistory[1]).toEqual(old)
  })

  it('mengosongkan riwayat, termasuk catatan lama, saat perangkat lain melakukan reset', async () => {
    const old = { id: 'ALT-LAMA', timestamp: Date.now() - 864e5, waste: 'inorganic', moisture: 20, success: true, servo: 135, organic: 0, inorganic: 80, available: 100 }
    localStorage.setItem('pilah-v1-realHistory', JSON.stringify([old]))
    const before = sort(80)
    await sync([before])
    expect(usePilah.getState().realHistory).toHaveLength(2)
    const resetAt = before.timestamp + 1
    respond({ reading: null, sorts: [], resetAt })
    await usePilah.getState().syncRealTelemetry()
    expect(usePilah.getState().realHistory).toEqual([])
    expect(localStorage.getItem('pilah-v1-realHistory')).toBe('[]')
    // Respons lama yang datang terlambat tidak memunculkan data kembali; pemilahan baru tetap masuk
    const after = sort(20, { timestamp: resetAt + 1 })
    respond({ reading: null, sorts: [before, after], resetAt })
    await usePilah.getState().syncRealTelemetry()
    expect(usePilah.getState().realHistory.map(({ timestamp }) => timestamp)).toEqual([after.timestamp])
  })

  it('hanya mengosongkan riwayat jika server menerima reset', async () => {
    await sync([sort(80)])
    const reset = () => usePilah.getState().resetDevice()
    respond({}, 401); expect(await reset()).toBe('signed-out')
    respond({}, 503); expect(await reset()).toBe('not-configured')
    respond({}, 500); expect(await reset()).toBe('failed')
    expect(usePilah.getState().realHistory).toHaveLength(1)
    respond({ resetAt: Date.now() }); expect(await reset()).toBe('reset')
    expect(usePilah.getState().realHistory).toEqual([])
  })

  it('membaca format bacaan API dan mengutamakan jarak daripada detected', async () => {
    await sync([], { ...live, timestamp: Date.now() - 5000 })
    expect(usePilah.getState().realTelemetry).toMatchObject({ organic: 0, inorganic: 0, intakeDistance: 388, detected: false })
    await sync([], { ...live, masuk: -1, s3: -1, detected: true, timestamp: Date.now() - 4000 })
    expect(usePilah.getState().realTelemetry).toMatchObject({ detected: false })
    expect(usePilah.getState().realHistory).toEqual([])
  })

  it('menghitung ulang kapasitas riwayat saat kedalaman wadah berubah', async () => {
    await sync([sort(80)])
    usePilah.getState().saveSettings({ ...usePilah.getState().settings, depthOrganic: 40 })
    expect(usePilah.getState().realHistory[0].organic).toBe(75)
  })

  it('memakai kedalaman wadah 20 cm dan ambang deteksi di bawah 8 cm', async () => {
    expect(initial.settings).toMatchObject({ depthOrganic: 20, depthInorganic: 20 })
    const read = async (masuk: number) => {
      await sync([], { ...live, organik: 20, anorganik: 5, masuk, timestamp: Date.now() })
      return usePilah.getState().realTelemetry
    }
    expect(await read(7)).toMatchObject({ organic: 0, inorganic: 75, detected: true })
    expect(await read(8)).toMatchObject({ detected: false })
  })

  it('mengikuti kejadian dari Nano walau jarak sampah masuk sudah kosong', async () => {
    await sync([], { ...live, event: 'ORGANIK', masuk: 37, timestamp: Date.now() })
    expect(usePilah.getState().realTelemetry).toMatchObject({ detected: true, intakeDistance: 37 })
    await sync([], { ...live, event: '-', masuk: 7, timestamp: Date.now() })
    expect(usePilah.getState().realTelemetry).toMatchObject({ detected: false })
  })

  it('membaca mode dan sudut servo yang dilaporkan alat', async () => {
    await sync([], { ...live, timestamp: Date.now() })
    expect(usePilah.getState().realReported.automatic).toBe(false)
    await sync([], { ...live, automatic: false, angle: 120, timestamp: Date.now() })
    expect(usePilah.getState().realReported.automatic).toBe(true)
    expect(usePilah.getState().realTelemetry).toMatchObject({ automatic: false, angle: 120 })
  })

  it('menilai koneksi alat dengan jam server, bukan jam peramban', async () => {
    const now = Date.now() - 3600000
    respond({ now, reading: { ...live, timestamp: now - 3000 }, sorts: [] })
    await usePilah.getState().syncRealTelemetry()
    expect(usePilah.getState().realOnline).toBe(true)
    respond({ now: Date.now() + 3600000, reading: { ...live, timestamp: Date.now() }, sorts: [] })
    await usePilah.getState().syncRealTelemetry()
    expect(usePilah.getState().realOnline).toBe(false)
  })

  it('menerapkan pengaturan bersama sekali, tanpa menimpa perubahan lokal sesudahnya', async () => {
    const settings = { ...initial.settings, mode: 'real', depthOrganic: 25 }
    respond({ shared: { settings, updatedAt: 100 } })
    await usePilah.getState().syncSettings()
    expect(usePilah.getState().settings.depthOrganic).toBe(25)
    usePilah.getState().saveSettings({ ...usePilah.getState().settings, depthOrganic: 30 })
    await usePilah.getState().syncSettings()
    expect(usePilah.getState().settings.depthOrganic).toBe(30)
    respond({ shared: null })
    await usePilah.getState().syncSettings()
    expect(usePilah.getState().settings.depthOrganic).toBe(30)
  })

  it('menerapkan Efek Natal dari pengaturan bersama tanpa mencampurnya ke pengaturan alat', async () => {
    useFestive.getState().setChoice('auto')
    respond({ shared: { settings: { ...initial.settings, festive: 'off' }, updatedAt: 100 } })
    await usePilah.getState().syncSettings()
    expect(useFestive.getState().choice).toBe('off')
    expect(usePilah.getState().settings).not.toHaveProperty('festive')
    // Pengaturan bersama dari versi lama tidak mengubah pilihan di peramban ini
    respond({ shared: { settings: initial.settings, updatedAt: 200 } })
    await usePilah.getState().syncSettings()
    expect(useFestive.getState().choice).toBe('off')
  })

  it('membedakan hasil penyimpanan pengaturan bersama', async () => {
    const share = () => usePilah.getState().shareSettings(usePilah.getState().settings)
    respond({}, 401); expect(await share()).toBe('signed-out')
    respond({}, 503); expect(await share()).toBe('not-configured')
    const mock = respond({ shared: { updatedAt: 200 } }); expect(await share()).toBe('shared')
    expect(mock.mock.calls[0][1]).toMatchObject({ method: 'PUT', body: JSON.stringify(usePilah.getState().settings) })
    expect(usePilah.getState().settingsVersion).toBe(200)
  })

  it('mengirim perintah ke alat dan mengabaikan keadaan yang lebih lama', async () => {
    const send = () => usePilah.getState().controlDevice({ type: 'servo', angle: 120 })
    respond({}, 401); expect(await send()).toBe('signed-out')
    respond({}, 503); expect(await send()).toBe('not-configured')
    const control = { automatic: false, angle: 120, updatedAt: 500, restartAt: 0 }
    const mock = respond({ control }); expect(await send()).toBe('sent')
    expect(mock.mock.calls[0][1]).toMatchObject({ method: 'POST', body: '{"type":"servo","angle":120}' })
    respond({ reading: null, sorts: [], control: { ...control, automatic: true, angle: 90, updatedAt: 400 } })
    await usePilah.getState().syncRealTelemetry()
    expect(usePilah.getState().deviceControl).toEqual(control)
  })

  it('menampilkan notifikasi alat dan mengingat yang dibaca atau dihapus di peramban ini', async () => {
    const notice = (id: string, timestamp: number) => ({ id, timestamp, title: id, detail: '', severity: 'warning' })
    const notices = [notice('100000-a', 100000), notice('200000-b', 200000)]
    respond({ reading: null, sorts: [], notices })
    await usePilah.getState().syncRealTelemetry()
    expect(activeNotices(usePilah.getState()).map(({ id, read }) => [id, read])).toEqual([['200000-b', false], ['100000-a', false]])
    usePilah.getState().updateNotices((previous) => previous.filter(({ id }) => id !== '100000-a').map((entry) => ({ ...entry, read: true })))
    // Setelah halaman dimuat ulang, server mengirim notifikasi yang sama lagi
    usePilah.setState({ realNotices: [], noticeMarks: JSON.parse(localStorage.getItem('pilah-v1-noticeMarks')!) })
    const mock = respond({ reading: null, sorts: [], notices: [...notices, notice('300000-c', 300000)] })
    await usePilah.getState().syncRealTelemetry()
    await usePilah.getState().syncRealTelemetry()
    expect(activeNotices(usePilah.getState()).map(({ id, read }) => [id, read])).toEqual([['300000-c', false], ['200000-b', true]])
    expect(mock.mock.calls[1][0]).toMatch(/&notices=240000$/)
    expect(usePilah.getState().notices).toBe(initial.notices)
  })

  it('mengekspor Excel dari data alat, termasuk saat kapasitas tidak dilaporkan', async () => {
    await sync([sort(80), sort(20)])
    const rows = filterHistory(activeHistory(usePilah.getState()), range)
    expect(summarize(rows)).toMatchObject({ success: 2, organic: 1, inorganic: 1, inorganicSamples: 0 })
    const report = await exported(() => exportReport(rows, range, 'real'))
    expect(report.name).toMatch(/^pilah-laporan-alat-.*\.xlsx$/)
    expect(report.text).toContain('perangkat fisik PILAH-001')
    expect(report.text).toContain(rows[0].id)
    expect(report.text).not.toContain('NaN')
    const history = await exported(() => exportHistory(rows, range, 'real'))
    expect(history.text).toContain(rows[1].id)
  })

  it('tetap mengekspor data simulasi pada mode demo', async () => {
    usePilah.setState({ settings: { ...initial.settings, mode: 'simulation' } })
    const rows = filterHistory(activeHistory(usePilah.getState()), range)
    const report = await exported(() => exportReport(rows, range, 'simulation'))
    expect(report.name).toMatch(/^pilah-laporan-2/)
    expect(report.text).toContain('Data dari mode simulasi')
  })
})
