import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { unzipSync, strFromU8 } from 'fflate'
import { exportHistory, exportReport } from './report'
import { activeHistory, filterHistory, summarize, usePilah } from './service'

const range = { period: 'week' as const, start: '', end: '' }
const initial = usePilah.getState()
let clock = 0
/** Bacaan seperti yang dikirim ESP32, ditambah timestamp dari server. */
const reading = (masuk: number, moisture: number, extra = {}) => ({
  moisture, raw: 500, s3: masuk, masuk, s1: 10, s2: -1, organik: 10, anorganik: -1, timestamp: Date.now() - 10000 + clock++, ...extra,
})
async function sync(value: unknown) {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ reading: value }))))
  await usePilah.getState().syncRealTelemetry()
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

  it('mencatat satu pemilahan per bacaan dengan sampah terdeteksi', async () => {
    const wet = reading(8, 71)
    await sync(wet)
    await sync(wet)
    await sync(reading(40, 90))
    await sync(reading(-1, 90))
    await sync(reading(15, 70))
    expect(usePilah.getState().realHistory.map(({ waste, servo, organic, inorganic }) => ({ waste, servo, organic, inorganic }))).toEqual([
      { waste: 'inorganic', servo: 135, organic: 75, inorganic: null },
      { waste: 'organic', servo: 45, organic: 75, inorganic: null },
    ])
  })

  it('membaca format respons API dan mengutamakan jarak daripada detected', async () => {
    const api = { anorganik: 386, detected: false, device_id: 'PILAH-001', kategori: 'ANORGANIK', masuk: 388, moisture: 70, organik: 23, raw: 515, s1: 23, s2: 386, s3: 388, servo_active: 1, timestamp: Date.now() - 5000, ultrasonicIntake: true }
    await sync(api)
    expect(usePilah.getState().realTelemetry).toMatchObject({ organic: 43, inorganic: 0, intakeDistance: 388, detected: false })
    await sync({ ...api, masuk: -1, s3: -1, detected: true, timestamp: api.timestamp + 1 })
    expect(usePilah.getState().realHistory).toEqual([])
    await sync({ ...api, masuk: 8, s3: 8, timestamp: api.timestamp + 2 })
    expect(usePilah.getState().realHistory).toHaveLength(1)
  })

  it('mengabaikan bacaan lama dan tidak mengubah riwayat simulasi', async () => {
    const before = usePilah.getState().history
    await sync(reading(8, 80, { timestamp: Date.now() - 60000 }))
    expect(usePilah.getState().realHistory).toEqual([])
    await sync(reading(8, 80))
    expect(activeHistory(usePilah.getState())).toHaveLength(1)
    expect(usePilah.getState().history).toBe(before)
  })

  it('menggabungkan catatan dari tab lain', async () => {
    await sync(reading(8, 80))
    usePilah.setState({ realHistory: [] })
    await sync(reading(8, 20))
    expect(JSON.parse(localStorage.getItem('pilah-v1-realHistory')!)).toHaveLength(2)
  })

  it('mengekspor Excel dari data alat, termasuk saat kapasitas tidak dilaporkan', async () => {
    await sync(reading(8, 80))
    await sync(reading(8, 20))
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
