import { useEffect, useRef } from 'react'

type Flake = { x: number; y: number; size: number; speed: number; sway: number; phase: number; alpha: number }

const frameMs = 1000 / 30

function createFlake(width: number, height: number): Flake {
  const size = 2 + Math.floor(Math.random() * 3)
  return {
    x: Math.random() * width,
    y: Math.random() * height,
    size,
    speed: 14 + size * 9 + Math.random() * 16,
    sway: 4 + Math.random() * 12,
    phase: Math.random() * Math.PI * 2,
    alpha: 0.4 + Math.random() * 0.5,
  }
}

export function Snowfall({ dark }: { dark: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = ref.current
    const context = canvas?.getContext('2d')
    if (!canvas || !context) return
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
    let flakes: Flake[] = []
    let frame = 0
    let last = 0

    const resize = () => {
      canvas.width = window.innerWidth
      canvas.height = window.innerHeight
      const count = Math.min(120, Math.round((canvas.width * canvas.height) / 13000))
      flakes = Array.from({ length: count }, () => createFlake(canvas.width, canvas.height))
    }
    const draw = (now: number) => {
      frame = requestAnimationFrame(draw)
      if (now - last < frameMs - 2) return
      // Batasi lompatan setelah tab kembali dibuka
      const seconds = Math.min(now - last, 100) / 1000
      last = now
      context.clearRect(0, 0, canvas.width, canvas.height)
      context.fillStyle = dark ? '#fff' : '#7fa6bc'
      for (const flake of flakes) {
        flake.y += flake.speed * seconds
        if (flake.y > canvas.height) {
          flake.y = -flake.size
          flake.x = Math.random() * canvas.width
        }
        context.globalAlpha = flake.alpha
        context.fillRect(Math.round(flake.x + Math.sin(now / 1400 + flake.phase) * flake.sway), Math.round(flake.y), flake.size, flake.size)
      }
    }
    const restart = () => {
      cancelAnimationFrame(frame)
      context.clearRect(0, 0, canvas.width, canvas.height)
      if (!reduced.matches) frame = requestAnimationFrame(draw)
    }

    resize()
    restart()
    window.addEventListener('resize', resize)
    reduced.addEventListener('change', restart)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('resize', resize)
      reduced.removeEventListener('change', restart)
    }
  }, [dark])

  return <canvas ref={ref} aria-hidden='true' className='festive-snow'/>
}

export function FestiveLights() {
  return <div aria-hidden='true' className='festive-lights'><span/><span/></div>
}

export function SantaHat() {
  return <svg aria-hidden='true' className='festive-hat' viewBox='0 0 14 10' shapeRendering='crispEdges'>
    <path fill='#d8343f' d='M5 1h5v1h1v1h1v2h1v2H2V5h1V3h1V2h1z'/>
    <path fill='#a8232f' d='M10 3h1v2h1v2h-2z'/>
    <path fill='#fff' d='M1 7h12v2H1zM1 3h3v3H1z'/>
    <path fill='#c9dce6' d='M1 9h12v1H1z'/>
  </svg>
}
