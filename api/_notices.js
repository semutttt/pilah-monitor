/** ESP32 mengirim data paling lambat tiap 5 detik, jadi diam selama ini berarti alat terputus. */
const OFFLINE_MS = 60 * 1000
/** Kondisi harus bertahan selama ini sebelum diberitahukan, agar satu bacaan sensor yang meleset diabaikan. */
const BIN_CONFIRM_MS = 8 * 1000
const SENSOR_CONFIRM_MS = 30 * 1000
/** Kapasitas harus turun sejauh ini (persen) di bawah batas agar peringatan tidak berulang di sekitar batas. */
const RECOVERY_MARGIN = 5
/** HC-SR04 tidak dapat membaca jarak di bawah 2 cm, jadi wadah dianggap penuh sebelum kapasitasnya 100%. */
const FULL_LEVEL = 95
/** Sama dengan JARAK_PENUH_CM pada kode Arduino Nano: pada jarak ini Nano menolak memilah. */
const FULL_DISTANCE_CM = 5

/** Sama dengan nilai awal di dashboard, dipakai selama pengaturan bersama belum pernah disimpan. */
const defaults = { depthOrganic: 20, depthInorganic: 20, warningLevel: 80 }
const bins = [
  { key: 'organic', name: 'organik', fields: ['organik', 's1'], depthKey: 'depthOrganic' },
  { key: 'inorganic', name: 'anorganik', fields: ['anorganik', 's2'], depthKey: 'depthInorganic' },
]

const notice = (timestamp, key, severity, title, detail) => ({ id: `${timestamp}-${key}`, timestamp, severity, title, detail })

function duration(ms) {
  const minutes = Math.max(1, Math.round(ms / 60000))
  const parts = [[Math.floor(minutes / 1440), 'hari'], [Math.floor(minutes / 60) % 24, 'jam'], [minutes % 60, 'menit']]
  return parts.filter(([value]) => value).slice(0, 2).map(([value, unit]) => `${value} ${unit}`).join(' ')
}

/** Peringatan jika alat berhenti mengirim. Isinya selalu sama untuk bacaan terakhir yang sama, jadi tidak perlu disimpan dulu. */
export function offlineNotice(latest, now = Date.now()) {
  if (!latest || now - latest.timestamp < OFFLINE_MS) return null
  return notice(latest.timestamp, 'offline', 'critical', 'Alat terputus', 'Tidak ada data dari ESP32 sejak waktu ini. Periksa daya dan WiFi alat.')
}

/**
 * Membandingkan bacaan baru dengan keadaan peringatan yang tersimpan.
 * Mengembalikan pembaruan Firebase: notifikasi baru di `notices` dan keadaan terbaru di `alerts`.
 */
export function noticeUpdates({ reading, previous, alerts, settings }) {
  const now = reading.timestamp
  const limits = { ...defaults, ...settings }
  const added = []
  const states = { ...alerts }

  const offline = offlineNotice(previous, now)
  if (offline) {
    added.push(offline, notice(now, 'online', 'info', 'Alat terhubung kembali', `Sempat terputus selama ${duration(now - previous.timestamp)}.`))
  }

  /** Mengembalikan true hanya saat kondisi baru dipastikan berubah. */
  const changed = (key, present, confirmMs) => {
    const { active = false, since } = states[key] ?? {}
    if (present === active) {
      states[key] = active ? { active } : null
      return false
    }
    // Selang saat alat terputus tidak dihitung sebagai bukti
    if (!since || offline) {
      states[key] = { active, since: now }
      return false
    }
    if (now - since < confirmMs) return false
    states[key] = present ? { active: true } : null
    return true
  }

  for (const { key, name, fields, depthKey } of bins) {
    const distance = fields.map((field) => reading[field]).find((value) => value !== undefined)
    if (distance === undefined) continue
    const depth = limits[depthKey]
    const unread = distance < 0
    const faulty = unread || distance > depth * 1.5
    const sensorKey = `${key}-sensor`
    if (changed(sensorKey, faulty, SENSOR_CONFIRM_MS)) {
      added.push(!faulty ? notice(now, sensorKey, 'info', `Sensor wadah ${name} kembali normal`, `Jarak terbaca ${distance} cm.`)
        : unread ? notice(now, sensorKey, 'warning', `Sensor wadah ${name} tidak terbaca`, 'Periksa kabel ultrasoniknya, atau apakah isi wadah terlalu dekat dengan sensor.')
          : notice(now, sensorKey, 'warning', `Bacaan sensor wadah ${name} tidak wajar`, `Terbaca ${distance} cm, padahal kedalaman wadah ${depth} cm. Periksa arah sensor atau kedalaman wadah di Pengaturan.`))
    }
    // Kapasitas tidak diketahui selama sensornya bermasalah, jadi keadaan terakhir dipertahankan
    if (faulty) continue

    const level = Math.max(0, Math.round((1 - distance / depth) * 100))
    const margin = (alertKey) => states[alertKey]?.active ? RECOVERY_MARGIN : 0
    const fullKey = `${key}-full`
    const warningKey = `${key}-warning`
    const full = distance <= FULL_DISTANCE_CM || level >= FULL_LEVEL - margin(fullKey)
    const warning = full || level >= limits.warningLevel - margin(warningKey)
    const fullChanged = changed(fullKey, full, BIN_CONFIRM_MS)
    const warningChanged = changed(warningKey, warning, BIN_CONFIRM_MS)
    if (fullChanged && full) added.push(notice(now, fullKey, 'critical', `Wadah ${name} penuh`, 'Kosongkan wadah sebelum melanjutkan pemilahan.'))
    else if (warningChanged && warning) added.push(notice(now, warningKey, 'warning', `Wadah ${name} mencapai ${level}%`, `Kapasitas melewati batas peringatan ${limits.warningLevel}%.`))
    else if (warningChanged) added.push(notice(now, warningKey, 'info', `Wadah ${name} sudah lega`, `Kapasitas turun menjadi ${level}%.`))
  }

  return { alerts: states, ...Object.fromEntries(added.map((entry) => [`notices/${entry.id}`, entry])) }
}
