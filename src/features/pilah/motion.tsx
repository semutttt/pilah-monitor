import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { useRouterState } from '@tanstack/react-router'
import { Leaf, LogOut, Milk, Recycle } from 'lucide-react'
import { useAccess } from './access'
import { number } from './service'
import './motion.css'

const WELCOME_MS = 1700
/** Batas menunggu layar tertutup, misalnya jika tab disembunyikan dan animasinya tidak berjalan. */
const FAREWELL_COVER_LIMIT_MS = 2000
const FAREWELL_MS = 1300
const COUNT_MS = 1000

export const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** Sambutan setelah login. Isi halaman menunggu sampai sambutan mulai terbuka. */
export function Welcome({ admin }: { admin: boolean }) {
  const entering = useAccess((state) => state.entering)
  const [shown, setShown] = useState(() => entering && !reducedMotion())

  useEffect(() => {
    if (!entering) return
    const timer = window.setTimeout(() => useAccess.setState({ entering: false }), shown ? WELCOME_MS : 0)
    return () => window.clearTimeout(timer)
  }, [entering, shown])

  if (!shown) return null
  return <div
    role='status' className={`welcome${entering ? '' : ' welcome-leave'}`}
    onClick={() => useAccess.setState({ entering: false })}
    onAnimationEnd={(event) => { if (event.target === event.currentTarget) setShown(false) }}
  >
    <div aria-hidden='true' className='welcome-art'>
      <span className='welcome-ring'/><span className='welcome-ring welcome-ring-late'/>
      <span className='welcome-orbit'><Leaf size={24}/></span>
      <span className='welcome-orbit welcome-orbit-opposite'><Milk size={24}/></span>
      <span className='welcome-logo'><Recycle size={54} strokeWidth={2}/></span>
    </div>
    <p className='welcome-title'>Selamat datang{admin ? ', Admin' : ''}</p>
    <p className='welcome-text'>{admin ? 'Menyiapkan kendali dan data alat…' : 'Menyiapkan data pemantauan…'}</p>
    <span aria-hidden='true' className='welcome-bar'/>
  </div>
}

let onCovered: (() => void) | undefined

/** Menutup layar dengan salam perpisahan. Selesai saat halaman di bawahnya sudah tidak terlihat. */
export async function farewell() {
  if (reducedMotion()) return
  await new Promise<void>((resolve) => {
    onCovered = resolve
    window.setTimeout(resolve, FAREWELL_COVER_LIMIT_MS)
    useAccess.setState({ leaving: true })
  })
}

/** Salam setelah keluar akun. Dipasang di luar halaman agar tetap tampil saat berpindah ke halaman login. */
export function Farewell() {
  const leaving = useAccess((state) => state.leaving)
  const ready = useRouterState({ select: (state) => state.status === 'idle' && state.location.pathname.startsWith('/login') })
  const [opening, setOpening] = useState(false)

  useEffect(() => {
    if (!leaving || !ready) return
    const timer = window.setTimeout(() => setOpening(true), FAREWELL_MS)
    return () => window.clearTimeout(timer)
  }, [leaving, ready])

  if (!leaving) return null
  return <div
    role='status' className={`welcome farewell${opening ? ' welcome-leave' : ''}`}
    onClick={() => { if (ready) setOpening(true) }}
    onAnimationEnd={(event) => {
      if (event.animationName === 'farewell-cover') onCovered?.()
      if (event.animationName !== 'welcome-leave') return
      setOpening(false)
      useAccess.setState({ leaving: false })
    }}
  >
    <div aria-hidden='true' className='welcome-art'>
      <span className='welcome-ring'/><span className='welcome-ring welcome-ring-late'/>
      <span className='welcome-orbit'><Leaf size={24}/></span>
      <span className='welcome-orbit welcome-orbit-opposite'><Milk size={24}/></span>
      <span className='welcome-logo'><Recycle size={54} strokeWidth={2}/></span>
      <span className='farewell-badge'><LogOut size={18} strokeWidth={2.4}/></span>
    </div>
    <p className='welcome-title'>Sampai jumpa, Admin</p>
    <p className='welcome-text'>Anda sudah keluar dari akun.</p>
  </div>
}

/** Angka yang bergerak dari nilai sebelumnya ke nilai terbaru. */
export function CountUp({ value, suffix = '' }: { value: number; suffix?: string }) {
  const waiting = useAccess((state) => state.entering)
  const [shown, setShown] = useState(0)
  const current = useRef(0)

  useEffect(() => {
    if (waiting) return
    const from = current.current
    const start = performance.now()
    const length = from === value || reducedMotion() ? 0 : COUNT_MS
    let frame = requestAnimationFrame(function step(now) {
      const progress = length ? Math.min(1, Math.max(0, now - start) / length) : 1
      current.current = progress === 1 ? value : from + (value - from) * (1 - (1 - progress) ** 3)
      setShown(current.current)
      if (progress < 1) frame = requestAnimationFrame(step)
    })
    return () => cancelAnimationFrame(frame)
  }, [value, waiting])

  return <>{number(shown === value ? value : Math.round(shown))}{suffix}</>
}

const leaves = [[6, 15, 0, 13], [24, 11, -7, 16], [43, 17, -3, 14], [61, 12, -11, 17], [82, 15, -5, 15]] as const

/** Daun yang melayang di latar banner. */
export function DriftingLeaves() {
  return <div aria-hidden='true' className='hero-leaves'>
    {leaves.map(([left, size, delay, duration]) => <Leaf key={left} size={size} style={{ left: `${left}%`, animationDelay: `${delay}s`, animationDuration: `${duration}s` } as CSSProperties}/>)}
  </div>
}
