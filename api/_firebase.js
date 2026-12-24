import { cert, getApps, initializeApp } from 'firebase-admin/app'
import { getDatabase } from 'firebase-admin/database'

/** Lokasi data PILAH-001 di Firebase. Awalan "_" membuat Vercel tidak menjadikan berkas ini endpoint. */
export function deviceRef() {
  const app = getApps()[0] ?? initializeApp({
    credential: cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON)),
    databaseURL: process.env.FIREBASE_DATABASE_URL,
  })
  return getDatabase(app).ref('devices/PILAH-001')
}
