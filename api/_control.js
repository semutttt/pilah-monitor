/** Sudut aman servo, sama dengan SUDUT_ORGANIK dan SUDUT_NON_ORGANIK pada kode Arduino Nano. */
export const MIN_ANGLE = 45
export const MAX_ANGLE = 135
export const NEUTRAL_ANGLE = 90
/** Mode manual berakhir sendiri setelah selang ini tanpa perintah baru, agar pemilahan tidak berhenti karena lupa. */
const MANUAL_TIMEOUT_MS = 10 * 60 * 1000
/** Perintah mulai ulang yang lebih lama dari ini diabaikan, misalnya jika alat baru dinyalakan. */
const RESTART_TIMEOUT_MS = 60 * 1000

/** Keadaan yang diminta dari alat saat ini, atau null jika belum pernah ada perintah. */
export function activeControl(saved, now = Date.now()) {
  if (!saved) return null
  const control = { automatic: saved.automatic, angle: saved.angle, updatedAt: saved.updatedAt, restartAt: saved.restartAt ?? 0 }
  const expiresAt = saved.updatedAt + MANUAL_TIMEOUT_MS
  return !saved.automatic && now >= expiresAt
    ? { ...control, automatic: true, angle: NEUTRAL_ANGLE, updatedAt: expiresAt }
    : control
}

/** Perintah ringkas untuk ESP32: "<A|M>,<sudut>,<id mulai ulang atau 0>". */
export function encodeControl(saved, now = Date.now()) {
  const { automatic, angle, restartAt } = activeControl(saved, now) ?? { automatic: true, angle: NEUTRAL_ANGLE, restartAt: 0 }
  return `${automatic ? 'A' : 'M'},${angle},${now - restartAt < RESTART_TIMEOUT_MS ? restartAt : 0}`
}
