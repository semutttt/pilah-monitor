import { create } from 'zustand'
import { expireSession } from './access'
import { useFestive, type FestiveChoice } from './festive'

export type Waste = 'organic' | 'inorganic' | 'unknown'
export type Mode = 'simulation' | 'real'
export type Severity = 'info' | 'warning' | 'critical'
export type Settings = {
  appName: string
  operator: string
  threshold: number
  dry: number
  wet: number
  depthOrganic: number
  depthInorganic: number
  warningLevel: number
  mode: Mode
}
/** Pengaturan yang disimpan di server untuk semua peramban. */
export type SharedSettings = Settings & { festive?: FestiveChoice }
/** Sama dengan JARAK_DETEKSI_CM pada kode Arduino Nano: ada sampah jika jarak DI BAWAH ini. */
export const INTAKE_DETECT_THRESHOLD_CM = 8
export const intakeDetected = (distance: number) => distance > 0 && distance < INTAKE_DETECT_THRESHOLD_CM
/** Batas pada kode alat lama, hanya untuk catatan tanpa kategori. Sekarang Nano yang menentukan kategorinya. */
export const DEVICE_ORGANIC_THRESHOLD = 70
/** Sama dengan SUDUT_ORGANIK dan SUDUT_NON_ORGANIK pada kode Arduino Nano. */
export const DEVICE_SERVO = { organic: 45, inorganic: 135 } as const

export type Telemetry = {
  moisture: number
  organic: number
  inorganic: number
  organicDistance: number
  inorganicDistance: number
  angle: number
  detected: boolean
  ultrasonicIntake: boolean
  intakeDistance: number
  sensor: boolean
  arduino: boolean
  esp32: boolean
  uart: boolean
  wifi: boolean
  servo: boolean
  automatic: boolean
  timestamp: number
}
export type SortingRecord = {
  id: string
  timestamp: number
  waste: Waste
  moisture: number | null
  success: boolean
  servo: number
  /** Kapasitas wadah dalam persen, atau null jika alat tidak melaporkannya. */
  organic: number | null
  inorganic: number | null
  available: number
}
export type Notice = {
  id: string
  title: string
  detail: string
  severity: Severity
  timestamp: number
  read: boolean
}
type DeviceCommand = { type: 'update'; values: Partial<Telemetry> } | { type: 'sort'; moisture?: number } | { type: 'empty' } | { type: 'restart' }
interface DeviceAdapter {
  read(): Telemetry | null
  send(command: DeviceCommand): boolean
}

const initialSettings: Settings = {
  appName: 'Pilah Monitor', operator: 'Operator', threshold: 55, dry: 0, wet: 100,
  depthOrganic: 20, depthInorganic: 20, warningLevel: 80, mode: 'real',
}
const openTelemetry = (organic = 68, inorganic = 42): Telemetry => ({
  moisture: 67, organic, inorganic, organicDistance: -1, inorganicDistance: -1,
  angle: 90, detected: false,
  ultrasonicIntake: true, intakeDistance: 25, sensor: true,
  arduino: true, esp32: true, uart: true, wifi: true, servo: true,
  automatic: true, timestamp: Date.now(),
})

const timeZone = 'Asia/Jakarta'
const dateFormat = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' })
const displayTime = new Intl.DateTimeFormat('id-ID', { timeZone, hour: '2-digit', minute: '2-digit' })
const displayDate = new Intl.DateTimeFormat('id-ID', { timeZone, day: '2-digit', month: 'short', year: 'numeric' })
export const dateKey = (date: number) => dateFormat.format(date)
export const formatTime = (date: number) => displayTime.format(date)
export const formatDate = (date: number) => displayDate.format(date)
export const number = (value: number) => value.toLocaleString('id-ID', { maximumFractionDigits: 1 })
export const wasteNames: Record<Waste, string> = { organic: 'Organik', inorganic: 'Anorganik', unknown: 'Tidak diketahui' }
export const connections = [
  ['arduino', 'Arduino Nano'], ['esp32', 'ESP32'], ['uart', 'Komunikasi UART'], ['wifi', 'Koneksi WiFi'],
] as const
export const clamp = (value: number) => Math.max(0, Math.min(100, value))

function load<T>(name: string, fallback: T): T {
  try {
    const saved = localStorage.getItem('pilah-v1-' + name)
    return saved ? JSON.parse(saved) as T : fallback
  } catch {
    return fallback
  }
}
function save(name: string, value: unknown) {
  try {
    localStorage.setItem('pilah-v1-' + name, JSON.stringify(value))
    return true
  } catch {
    return false
  }
}

function demoHistory(): SortingRecord[] {
  const counts = [112, 144, 123, 183, 158, 203, 177]
  const now = Date.now()
  const start = Date.parse(dateKey(now) + 'T00:00:00+07:00')
  return Array.from({ length: 62 }, (_, ago) => {
    const count = counts[6 - ago % 7] - (ago >= 7 ? 24 + ago % 17 : 0)
    const startOfDay = start - ago * 864e5
    const availableTime = ago === 0 ? now - start : 14 * 36e5
    return Array.from({ length: count }, (_, i) => {
      const organic = (i * 13 + ago * 3) % 100 < 64
      const successful = (i + ago) % 59 !== 1
      return {
        id: 'PLH-' + (ago * 250 + i + 10000),
        timestamp: startOfDay + (ago === 0 ? 0 : 7 * 36e5) + Math.floor(availableTime * (i + 1) / (count + 1)),
        waste: organic ? 'organic' as const : 'inorganic' as const,
        moisture: organic ? 57 + i % 37 : 12 + i % 37,
        success: successful, servo: successful ? organic ? 145 : 35 : 90,
        organic: (19 + i * 3 + ago * 5) % 83,
        inorganic: (8 + i * 2 + ago * 4) % 74,
        available: successful ? 100 : 75,
      }
    }).reverse()
  }).flat()
}

const noticesSeed: Notice[] = [
  { id: 'demo-1', title: 'Wadah organik mencapai 80%', detail: 'Kapasitas melewati batas peringatan pada sesi sebelumnya.', severity: 'warning', timestamp: Date.now() - 53 * 60000, read: false },
  { id: 'demo-2', title: 'Koneksi ESP32 dipulihkan', detail: 'Data telemetri simulasi kembali tersedia.', severity: 'info', timestamp: Date.now() - 127 * 60000, read: false },
  { id: 'demo-3', title: 'Simulasi siap digunakan', detail: 'Perangkat virtual PILAH-001 siap menerima data.', severity: 'info', timestamp: Date.now() - 186 * 60000, read: true },
]
type Condition = { key: string; title: string; detail: string; severity: Severity }
function activeConditions(telemetry: Telemetry, settings: Settings): Condition[] {
  const bins = (['organic', 'inorganic'] as const).flatMap((key) => {
    const level = telemetry[key]
    if (level < settings.warningLevel) return []
    const full = level >= 100
    return [{
      key: key + (full ? '-full' : '-warning'),
      title: full ? 'Wadah ' + wasteNames[key].toLowerCase() + ' penuh' : 'Wadah ' + wasteNames[key].toLowerCase() + ' mencapai ' + number(level) + '%',
      detail: full ? 'Kosongkan wadah sebelum melanjutkan pemilahan.' : 'Kapasitas melewati batas peringatan.',
      severity: full ? 'critical' as const : 'warning' as const,
    }]
  })
  const faults = [
    ['sensor', 'Sensor tidak memberikan data'], ['ultrasonicIntake', 'Ultrasonik sampah masuk terputus'],
    ['arduino', 'Arduino Nano terputus'], ['esp32', 'ESP32 terputus'],
    ['uart', 'Komunikasi UART gagal'], ['wifi', 'WiFi terputus'],
    ['servo', 'Servo mengalami gangguan'],
  ] as const
  return [...bins, ...faults.filter(([key]) => !telemetry[key]).map(([key, title]) => ({
    key, title, detail: 'Periksa status komponen di laboratorium simulasi.', severity: 'critical' as const,
  }))]
}

export function classify(telemetry: Telemetry, settings: Settings): Waste {
  if (!telemetry.sensor || !telemetry.arduino || !Number.isFinite(telemetry.moisture)
    || telemetry.moisture < settings.dry || telemetry.moisture > settings.wet) return 'unknown'
  const calibrated = (telemetry.moisture - settings.dry) / (settings.wet - settings.dry) * 100
  return calibrated >= settings.threshold ? 'organic' : 'inorganic'
}

type NoticeMarks = { read: string[]; hidden: string[] }
type AdminFailure = 'signed-out' | 'not-configured' | 'failed'
export type ShareResult = 'shared' | AdminFailure
export type ResetResult = 'reset' | AdminFailure
export type ControlResult = 'sent' | AdminFailure
/** Keadaan yang diminta dari alat. Alat sudah mengikutinya jika telemetrinya melaporkan hal yang sama. */
export type DeviceControl = { automatic: boolean; angle: number; updatedAt: number; restartAt: number }
export type ControlCommand = { type: 'mode'; automatic: boolean } | { type: 'servo'; angle: number } | { type: 'restart' }
type State = {
  settings: Settings
  telemetry: Telemetry
  realTelemetry: Telemetry | null
  realOnline: boolean
  realReported: Partial<Record<keyof Telemetry, boolean>>
  history: SortingRecord[]
  /** Pemilahan dari Firebase beserta catatan lama yang hanya ada di peramban ini. */
  realHistory: SortingRecord[]
  deviceSorts: DeviceSort[]
  /** Waktu reset riwayat alat terakhir. Catatan sampai waktu ini dibuang. */
  resetAt: number
  /** Perintah terakhir untuk alat, atau null jika belum pernah ada. */
  deviceControl: DeviceControl | null
  /** Waktu pengaturan bersama yang terakhir diterapkan di peramban ini. */
  settingsVersion: number
  /** Notifikasi simulasi. */
  notices: Notice[]
  /** Notifikasi alat dari server, tanpa yang dihapus di peramban ini. */
  realNotices: Notice[]
  noticeMarks: NoticeMarks
  running: boolean
  speed: number
  storageError: boolean
  syncRealTelemetry: () => Promise<void>
  syncSettings: () => Promise<void>
  shareSettings: (settings: SharedSettings) => Promise<ShareResult>
  command: (command: DeviceCommand) => boolean
  setRunning: (running: boolean) => void
  setSpeed: (speed: number) => void
  saveSettings: (settings: Settings) => void
  /** Mengubah notifikasi mode yang aktif. Untuk alat, status dibaca dan dihapus hanya berlaku di peramban ini. */
  updateNotices: (update: (previous: Notice[]) => Notice[]) => void
  reset: () => void
  /** Menghapus riwayat alat di Firebase, sehingga ikut kosong di semua peramban. */
  resetDevice: () => Promise<ResetResult>
  /** Mengirim perintah ke alat asli. Alat menjalankannya beberapa detik kemudian. */
  controlDevice: (command: ControlCommand) => Promise<ControlResult>
}
type Persistent = Pick<State, 'settings' | 'settingsVersion' | 'telemetry' | 'history' | 'notices' | 'noticeMarks' | 'speed'>
function persist(update: Partial<Persistent>) {
  return Object.entries(update).map(([key, value]) => save(key, value)).every(Boolean)
}

function announce(previous: State, telemetry: Telemetry, settings: Settings) {
  const existing = new Set(activeConditions(previous.telemetry, previous.settings).map(({ key }) => key))
  const additions = activeConditions(telemetry, settings).filter(({ key }) => !existing.has(key))
  return additions.length ? [
    ...additions.map(({ title, detail, severity }) => ({ id: crypto.randomUUID(), title, detail, severity, read: false, timestamp: Date.now() })),
    ...previous.notices,
  ] : previous.notices
}

function simulationResult(state: State, command: DeviceCommand): Partial<Persistent> {
  const now = Date.now()
  let telemetry = { ...state.telemetry, timestamp: now }
  let history = state.history
  switch (command.type) {
    case 'restart':
      telemetry = openTelemetry(telemetry.organic, telemetry.inorganic)
      break
    case 'empty':
      telemetry = { ...telemetry, organic: 0, inorganic: 0, detected: false }
      break
    case 'update':
      telemetry = { ...telemetry, ...command.values }
      break
    case 'sort': {
      telemetry.detected = true
      if (command.moisture !== undefined) telemetry.moisture = command.moisture
      const waste = classify(telemetry, state.settings)
      const success = waste !== 'unknown' && telemetry.servo && telemetry[waste] < 100 && telemetry.automatic
      if (success) {
        telemetry[waste] = clamp(telemetry[waste] + 2)
        telemetry.angle = waste === 'organic' ? 145 : 35
      }
      history = [{
        id: 'PLH-' + crypto.randomUUID().slice(0, 8).toUpperCase(), timestamp: now, waste,
        moisture: telemetry.sensor && telemetry.arduino ? telemetry.moisture : null, success, servo: telemetry.angle,
        organic: telemetry.organic, inorganic: telemetry.inorganic,
        available: connections.filter(([key]) => telemetry[key]).length * 25,
      }, ...history]
      break
    }
  }
  const notices = announce(state, telemetry, state.settings)
  return {
    telemetry,
    ...(history !== state.history ? { history } : {}),
    ...(notices !== state.notices ? { notices } : {}),
  }
}

const simulationAdapter: DeviceAdapter = {
  read: () => usePilah.getState().telemetry,
  send(command) {
    usePilah.setState((state) => {
      const update = simulationResult(state, command)
      return { ...update, storageError: !persist(update) }
    })
    return true
  },
}

export const TELEMETRY_API_URL = 'https://pilah-monitor.vercel.app/api/telemetry'
export const SETTINGS_API_URL = 'https://pilah-monitor.vercel.app/api/settings'
export const RESET_API_URL = 'https://pilah-monitor.vercel.app/api/reset'
export const CONTROL_API_URL = 'https://pilah-monitor.vercel.app/api/control'
export const DEVICE_TIMEOUT_MS = 15000

function readBoolean(obj: Record<string, unknown>, keys: string[]): boolean | undefined {
  for (const key of keys) {
    if (typeof obj[key] === 'boolean') return obj[key] as boolean
  }
  return undefined
}

function readNumber(obj: Record<string, unknown>, keys: string[]): number | undefined {
  for (const key of keys) {
    if (typeof obj[key] === 'number' && Number.isFinite(obj[key])) return obj[key] as number
  }
  return undefined
}

/** Kapasitas wadah (persen) dari jarak ultrasonik (cm), atau null jika sensor tidak membaca. */
const levelFromDistance = (distance: number | undefined, depth: number) => distance !== undefined && distance >= 0
  ? clamp(Math.round((1 - distance / Math.max(1, depth)) * 100))
  : null

/** `now` adalah jam server, karena jam peramban yang meleset membuat alat tampak terputus atau terus terhubung. */
export function parseRealReading(raw: unknown, settings: Settings, now = Date.now()): {
  telemetry: Telemetry | null
  online: boolean
  reported: Partial<Record<keyof Telemetry, boolean>>
} {
  if (!raw || typeof raw !== 'object') {
    return { telemetry: null, online: false, reported: {} }
  }
  const reading = raw as Record<string, unknown>
  const timestamp = typeof reading.timestamp === 'number' && Number.isFinite(reading.timestamp)
    ? reading.timestamp
    : null
  const online = timestamp !== null && now - timestamp < DEVICE_TIMEOUT_MS
  if (!online || timestamp === null) {
    return { telemetry: null, online: false, reported: {} }
  }

  const hasMoisture = typeof reading.moisture === 'number' && Number.isFinite(reading.moisture)
  const moisture = hasMoisture ? (reading.moisture as number) : 0
  const hasOrganic = typeof reading.organic === 'number' && Number.isFinite(reading.organic)
  const hasInorganic = typeof reading.inorganic === 'number' && Number.isFinite(reading.inorganic)
  const hasAngle = typeof reading.angle === 'number' && Number.isFinite(reading.angle)

  // Dukungan field dari ESP32 saat ini: s1/organik, s2/anorganik, s3/masuk (jarak dalam cm; -1 = tidak terbaca)
  const organicDistanceRaw = readNumber(reading, ['organik', 's1', 'organicDistance', 'organic_distance'])
  const inorganicDistanceRaw = readNumber(reading, ['anorganik', 's2', 'inorganicDistance', 'inorganic_distance'])
  const hasOrganicDistance = organicDistanceRaw !== undefined && organicDistanceRaw >= 0
  const hasInorganicDistance = inorganicDistanceRaw !== undefined && inorganicDistanceRaw >= 0
  const organic = hasOrganic ? (reading.organic as number) : levelFromDistance(organicDistanceRaw, settings.depthOrganic) ?? 0
  const inorganic = hasInorganic ? (reading.inorganic as number) : levelFromDistance(inorganicDistanceRaw, settings.depthInorganic) ?? 0

  const explicitIntakeConnected = readBoolean(reading, [
    'ultrasonicIntake', 'ultrasonic_intake', 'intakeSensor', 'intake_sensor', 'ultrasonic3', 'ultrasonic_3',
  ])
  const intakeDistanceRaw = readNumber(reading, [
    'masuk', 's3',
    'intakeDistance', 'intake_distance', 'ultrasonicIntakeDistance', 'ultrasonic_intake_distance',
    'distanceIntake', 'distance_intake', 'distance3', 'jarakMasuk', 'jarak_masuk',
  ])
  const hasIntakeDistance = intakeDistanceRaw !== undefined && intakeDistanceRaw >= 0
  const intakeDistance = hasIntakeDistance ? intakeDistanceRaw : -1
  const explicitDetected = readBoolean(reading, [
    'detected', 'wasteDetected', 'waste_detected', 'sampahMasuk', 'sampah_masuk',
  ])
  const ultrasonicIntake = explicitIntakeConnected !== undefined
    ? explicitIntakeConnected
    : (hasIntakeDistance || explicitDetected !== undefined)
  // Kejadian dari Nano paling tepat. Kode alat lama tidak mengirimnya, jadi jarak dipakai; -1 berarti tidak ada objek.
  const detected = typeof reading.event === 'string'
    ? reading.event !== '-'
    : intakeDistanceRaw !== undefined ? intakeDetected(intakeDistanceRaw) : explicitDetected ?? false

  const arduino = typeof reading.arduino === 'boolean' ? reading.arduino : hasMoisture
  const uart = typeof reading.uart === 'boolean' ? reading.uart : arduino
  const esp32 = typeof reading.esp32 === 'boolean' ? reading.esp32 : true
  const wifi = typeof reading.wifi === 'boolean' ? reading.wifi : true
  const sensor = typeof reading.sensor === 'boolean' ? reading.sensor : hasMoisture
  const servo = typeof reading.servo === 'boolean'
    ? reading.servo
    : typeof reading.servo_active === 'number'
      ? reading.servo_active === 1
      : false
  const automatic = typeof reading.automatic === 'boolean' ? reading.automatic : true

  const reported: Partial<Record<keyof Telemetry, boolean>> = {
    moisture: hasMoisture,
    organic: hasOrganic || hasOrganicDistance,
    inorganic: hasInorganic || hasInorganicDistance,
    organicDistance: hasOrganicDistance,
    inorganicDistance: hasInorganicDistance,
    angle: hasAngle,
    detected: explicitDetected !== undefined || hasIntakeDistance,
    ultrasonicIntake: explicitIntakeConnected !== undefined || intakeDistanceRaw !== undefined || explicitDetected !== undefined,
    intakeDistance: hasIntakeDistance,
    sensor: typeof reading.sensor === 'boolean' || hasMoisture,
    arduino: typeof reading.arduino === 'boolean' || hasMoisture,
    esp32: true,
    uart: typeof reading.uart === 'boolean' || arduino,
    wifi: true,
    servo: typeof reading.servo === 'boolean' || typeof reading.servo_active === 'number',
    automatic: typeof reading.automatic === 'boolean',
    timestamp: true,
  }

  return {
    online: true,
    reported,
    telemetry: {
      moisture,
      organic,
      inorganic,
      organicDistance: hasOrganicDistance ? organicDistanceRaw : -1,
      inorganicDistance: hasInorganicDistance ? inorganicDistanceRaw : -1,
      angle: hasAngle ? (reading.angle as number) : 90,
      detected,
      ultrasonicIntake,
      intakeDistance,
      sensor,
      arduino,
      esp32,
      uart,
      wifi,
      servo,
      automatic,
      timestamp,
    },
  }
}

/** Satu pemilahan yang dicatat API di Firebase. Jarak wadah dalam cm; -1 berarti tidak terbaca. */
export type DeviceSort = { timestamp: number; moisture: number; kategori?: string; organik?: number; anorganik?: number }

/**
 * Menyusun riwayat alat. Kapasitas dihitung dari jarak saat ditampilkan agar mengikuti kedalaman wadah terbaru.
 * `success` berarti servo diperintahkan memilah; alat tidak punya sensor untuk memastikan sampah jatuh.
 */
function deviceHistory(sorts: DeviceSort[], settings: Settings): SortingRecord[] {
  const records = sorts.map((sort): SortingRecord => {
    const organic = sort.kategori ? sort.kategori === 'ORGANIK' : sort.moisture > DEVICE_ORGANIC_THRESHOLD
    const waste = organic ? 'organic' : 'inorganic'
    return {
      id: 'ALT-' + sort.timestamp.toString(36).toUpperCase(),
      timestamp: sort.timestamp, waste, moisture: sort.moisture, success: true, servo: DEVICE_SERVO[waste],
      organic: levelFromDistance(sort.organik, settings.depthOrganic),
      inorganic: levelFromDistance(sort.anorganik, settings.depthInorganic),
      available: 100, // Data hanya sampai ke API jika seluruh jalur Nano, UART, ESP32, dan WiFi aktif
    }
  })
  // Catatan sebelum riwayat pindah ke Firebase hanya ada di peramban ini
  const unique = new Map([...load<SortingRecord[]>('realHistory', []), ...records].map((row) => [row.id, row]))
  return [...unique.values()].sort((a, b) => b.timestamp - a.timestamp)
}

/** Server hanya mengirim 50 notifikasi terbaru, jadi tanda untuk notifikasi yang lebih lama tidak diperlukan. */
const MAX_HIDDEN_NOTICES = 200

function mergeNotices(state: State, incoming: Omit<Notice, 'read'>[]): Partial<State> {
  const known = new Set([...state.realNotices.map(({ id }) => id), ...state.noticeMarks.hidden])
  const added = incoming.filter(({ id }) => !known.has(id)).map((notice) => ({ ...notice, read: state.noticeMarks.read.includes(notice.id) }))
  return added.length ? { realNotices: [...added, ...state.realNotices].sort((a, b) => b.timestamp - a.timestamp) } : {}
}

/** Membuang catatan alat sampai waktu reset, termasuk catatan lama yang hanya ada di peramban ini. */
function applyReset(state: State, resetAt: number): Partial<State> {
  if (resetAt <= state.resetAt) return {}
  const legacy = load<SortingRecord[]>('realHistory', [])
  const kept = legacy.filter(({ timestamp }) => timestamp > resetAt)
  const saved = kept.length === legacy.length || save('realHistory', kept)
  const deviceSorts = state.deviceSorts.filter(({ timestamp }) => timestamp > resetAt)
  return { resetAt, deviceSorts, realHistory: deviceHistory(deviceSorts, state.settings), ...(!saved && { storageError: true }) }
}

/** Jawaban telemetri yang diminta sebelum perintah dikirim bisa tiba belakangan, jadi yang lebih lama diabaikan. */
const newerControl = (current: DeviceControl | null, next: DeviceControl | null) =>
  current && (!next || next.updatedAt < current.updatedAt) ? current : next

const realDeviceAdapter: DeviceAdapter = {
  read: () => {
    const state = usePilah.getState()
    return state.realOnline ? state.realTelemetry : null
  },
  send: () => false,
}
export const deviceService = (mode: Mode): DeviceAdapter => mode === 'simulation' ? simulationAdapter : realDeviceAdapter

/** Mengirim perubahan yang hanya diterima API dari admin yang sudah login. */
async function adminRequest<T extends object>(url: string, method: 'PUT' | 'POST', body?: object): Promise<T | AdminFailure> {
  try {
    const response = await fetch(url, {
      method,
      ...(body && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    })
    if (response.status === 401) {
      expireSession()
      return 'signed-out'
    }
    if (response.status === 503) return 'not-configured'
    if (!response.ok) return 'failed'
    return await response.json() as T
  } catch {
    return 'failed'
  }
}

/** Permintaan berikutnya mundur sedikit agar pemilahan yang terlambat tersimpan tidak terlewat. */
const SYNC_OVERLAP_MS = 60000
let realSyncInFlight = false
const startingSettings = { ...initialSettings, ...load<Partial<Settings>>('settings', {}) }

export const usePilah = create<State>((set, get) => ({
  settings: startingSettings,
  settingsVersion: load('settingsVersion', 0),
  telemetry: { ...openTelemetry(), ...load<Partial<Telemetry>>('telemetry', {}) },
  realTelemetry: null,
  realOnline: false,
  realReported: {},
  history: load<SortingRecord[] | null>('history', null) ?? demoHistory(),
  realHistory: deviceHistory([], startingSettings),
  deviceSorts: [],
  resetAt: 0,
  deviceControl: null,
  notices: load('notices', noticesSeed),
  realNotices: [],
  noticeMarks: load('noticeMarks', { read: [], hidden: [] }),
  speed: load('speed', 2500),
  running: false,
  storageError: false,
  syncRealTelemetry: async () => {
    if (realSyncInFlight) return
    realSyncInFlight = true
    try {
      const newest = get().deviceSorts.reduce((time, { timestamp }) => Math.max(time, timestamp), 0)
      const since = Math.max(0, newest - SYNC_OVERLAP_MS)
      const noticesSince = Math.max(0, (get().realNotices[0]?.timestamp ?? 0) - SYNC_OVERLAP_MS)
      // Tanpa batas waktu, satu permintaan yang macet akan menghentikan semua pembaruan berikutnya
      const response = await fetch(`${TELEMETRY_API_URL}?since=${since}&notices=${noticesSince}`, { cache: 'no-store', signal: AbortSignal.timeout(10000) })
      if (!response.ok) {
        set({ realOnline: false })
        return
      }
      const data = await response.json()
      const parsed = parseRealReading(data?.reading, get().settings, data?.now)
      set({
        realTelemetry: parsed.telemetry,
        realOnline: parsed.online,
        realReported: parsed.reported,
        deviceControl: newerControl(get().deviceControl, data?.control ?? null),
      })
      set((state) => applyReset(state, data?.resetAt ?? 0))
      set((state) => mergeNotices(state, data?.notices ?? []))
      const known = new Set(get().deviceSorts.map(({ timestamp }) => timestamp))
      const added = ((data?.sorts ?? []) as DeviceSort[]).filter(({ timestamp }) => timestamp > get().resetAt && !known.has(timestamp))
      if (added.length) {
        const deviceSorts = [...get().deviceSorts, ...added]
        set({ deviceSorts, realHistory: deviceHistory(deviceSorts, get().settings) })
      }
    } catch {
      set({ realOnline: false })
    } finally {
      realSyncInFlight = false
    }
  },
  command: (command) => deviceService(get().settings.mode).send(command),
  setRunning: (running) => set({ running: running && get().settings.mode === 'simulation' }),
  setSpeed: (speed) => set({ speed, storageError: !persist({ speed }) }),
  saveSettings: (settings) => set((state) => {
    const notices = settings.mode === 'simulation' ? announce(state, state.telemetry, settings) : state.notices
    return { settings, notices, realHistory: deviceHistory(state.deviceSorts, settings), running: false, storageError: !persist({ settings, notices }) }
  }),
  syncSettings: async () => {
    try {
      const response = await fetch(SETTINGS_API_URL, { cache: 'no-store' })
      if (!response.ok) return
      const { shared } = await response.json() as { shared: { settings: SharedSettings; updatedAt: number } | null }
      if (!shared || shared.updatedAt <= get().settingsVersion) return
      const { festive, ...settings } = shared.settings
      get().saveSettings({ ...get().settings, ...settings })
      if (festive) useFestive.getState().setChoice(festive)
      set({ settingsVersion: shared.updatedAt, ...(!persist({ settingsVersion: shared.updatedAt }) && { storageError: true }) })
    } catch {
      // Pengaturan di peramban tetap dipakai sampai API dapat dihubungi
    }
  },
  shareSettings: async (settings) => {
    const result = await adminRequest<{ shared: { updatedAt: number } }>(SETTINGS_API_URL, 'PUT', settings)
    if (typeof result === 'string') return result
    const settingsVersion = result.shared.updatedAt
    set({ settingsVersion, ...(!persist({ settingsVersion }) && { storageError: true }) })
    return 'shared'
  },
  updateNotices: (update) => set((state) => {
    if (state.settings.mode === 'real') {
      const realNotices = update(state.realNotices)
      const kept = new Set(realNotices.map(({ id }) => id))
      const removed = state.realNotices.map(({ id }) => id).filter((id) => !kept.has(id))
      const noticeMarks = {
        read: realNotices.filter(({ read }) => read).map(({ id }) => id),
        hidden: [...removed, ...state.noticeMarks.hidden].slice(0, MAX_HIDDEN_NOTICES),
      }
      return { realNotices, noticeMarks, storageError: !persist({ noticeMarks }) }
    }
    const notices = update(state.notices)
    return { notices, storageError: !persist({ notices }) }
  }),
  reset: () => {
    if (get().settings.mode !== 'simulation') return
    const update = { telemetry: openTelemetry(0, 0), history: [], notices: [], speed: 2500 }
    set({ ...update, running: false, storageError: !persist(update) })
  },
  resetDevice: async () => {
    const result = await adminRequest<{ resetAt: number }>(RESET_API_URL, 'POST')
    if (typeof result === 'string') return result
    set((state) => applyReset(state, result.resetAt))
    return 'reset'
  },
  controlDevice: async (command) => {
    const result = await adminRequest<{ control: DeviceControl }>(CONTROL_API_URL, 'POST', command)
    if (typeof result === 'string') return result
    set((state) => ({ deviceControl: newerControl(state.deviceControl, result.control) }))
    return 'sent'
  },
}))

/** Riwayat untuk mode yang sedang aktif. */
export const activeHistory = (state: Pick<State, 'settings' | 'history' | 'realHistory'>) => state.settings.mode === 'simulation' ? state.history : state.realHistory
/** Notifikasi untuk mode yang sedang aktif. */
export const activeNotices = (state: Pick<State, 'settings' | 'notices' | 'realNotices'>) => state.settings.mode === 'simulation' ? state.notices : state.realNotices

export type Period = 'day' | 'week' | 'month' | 'custom'
export type Range = { period: Period; start: string; end: string }
export const defaultRange: Range = { period: 'week', start: '', end: '' }
const dayMs = 864e5
export function rangeBounds({ period, start, end }: Range, now = Date.now()) {
  const today = Date.parse(dateKey(now) + 'T00:00:00+07:00')
  const first = period === 'custom' ? start ? Date.parse(start + 'T00:00:00+07:00') : -Infinity
    : today - (period === 'day' ? 0 : period === 'week' ? 6 : 29) * dayMs
  const last = period === 'custom' ? end ? Date.parse(end + 'T00:00:00+07:00') + dayMs : Infinity : today + dayMs
  return { first, last }
}
export function filterHistory(history: SortingRecord[], range: Range) {
  const { first, last } = rangeBounds(range)
  return history.filter(({ timestamp }) => timestamp >= first && timestamp < last)
}
export function summarize(history: SortingRecord[]) {
  return history.reduce((stats, row) => {
    if (row.success) {
      stats.success++
      stats[row.waste]++
    }
    if (row.organic !== null) {
      stats.organicLevel += row.organic
      stats.organicSamples++
    }
    if (row.inorganic !== null) {
      stats.inorganicLevel += row.inorganic
      stats.inorganicSamples++
    }
    stats.availability += row.available
    return stats
  }, { success: 0, organic: 0, inorganic: 0, unknown: 0, organicLevel: 0, organicSamples: 0, inorganicLevel: 0, inorganicSamples: 0, availability: 0 })
}
export function chartSeries(history: SortingRecord[], range: Range) {
  const bounds = rangeBounds(range)
  const today = Date.parse(dateKey(Date.now()) + 'T00:00:00+07:00')
  const oldest = history[history.length - 1]
  const first = Number.isFinite(bounds.first) ? bounds.first : oldest ? Date.parse(dateKey(oldest.timestamp) + 'T00:00:00+07:00') : today
  const end = Number.isFinite(bounds.last) ? bounds.last : history[0] ? Date.parse(dateKey(history[0].timestamp) + 'T00:00:00+07:00') + dayMs : today + dayMs
  const days = Math.max(0, Math.ceil((end - first) / dayMs))
  const step = range.period === 'day' ? 3 * 36e5 : Math.max(1, Math.ceil(days / (range.period === 'month' ? 10 : 14))) * dayMs
  const labels = new Intl.DateTimeFormat('id-ID', days === 7 ? { timeZone, weekday: 'short' } : { timeZone, day: 'numeric', month: 'short' })
  const dayLabels = new Intl.DateTimeFormat('id-ID', { timeZone, day: 'numeric', month: 'short' })
  const weekday = new Intl.DateTimeFormat('id-ID', { timeZone, weekday: 'short' })
  /** Keterangan lengkap untuk laporan, misalnya "Sel, 22 Des" atau "1 Des – 3 Des". */
  const interval = (from: number) => {
    const until = Math.min(from + step, end)
    if (range.period === 'day') return `${formatTime(from)} – ${formatTime(until)}`
    if (until - from <= dayMs) return `${weekday.format(from)}, ${dayLabels.format(from)}`
    return `${dayLabels.format(from)} – ${dayLabels.format(until - 1)}`
  }
  const buckets = Array.from({ length: Math.ceil(Math.max(0, end - first) / step) }, (_, i) => ({
    interval: interval(first + i * step),
    label: range.period === 'day' ? formatTime(first + i * step) : labels.format(first + i * step),
    organic: 0, inorganic: 0, availability: 0, samples: 0,
  }))
  for (const row of history) {
    const bucket = buckets[Math.floor((row.timestamp - first) / step)]
    if (!bucket) continue
    if (row.success && row.waste !== 'unknown') bucket[row.waste]++
    bucket.availability += row.available
    bucket.samples++
  }
  return buckets.map((bucket) => ({ ...bucket, performance: bucket.samples ? Math.round(bucket.availability / bucket.samples) : null }))
}
