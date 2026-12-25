import { useEffect, useState, type FormEvent } from 'react'
import { useNavigate, useSearch } from '@tanstack/react-router'
import { ArrowRight, Eye, EyeOff, LoaderCircle, Recycle } from 'lucide-react'
import { canOpen, enterAsGuest, login, type LoginResult } from './access'
import { festiveActive, useFestive } from './festive'
import { SantaHat, Snowfall } from './festive-effects'
import { LoginIllustration } from './login-illustration'
import { usePilah } from './service'
import './login.css'

const failures: Record<Exclude<LoginResult, 'ok'>, string> = {
  'wrong-credentials': 'Username atau kata sandi salah.',
  'not-configured': 'Login admin belum aktif. Atur PILAH_ADMIN_PASSWORD di Vercel, lalu deploy ulang.',
  failed: 'Server tidak dapat dihubungi. Periksa koneksi internet, lalu coba lagi.',
}

export function LoginPage() {
  const { redirect } = useSearch({ from: '/login' })
  const navigate = useNavigate()
  const { settings, syncSettings } = usePilah()
  const festive = festiveActive(useFestive((state) => state.choice))
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [visible, setVisible] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const guestAllowed = !redirect || canOpen('guest', redirect)

  useEffect(() => { void syncSettings() }, [syncSettings])

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setBusy(true)
    setError('')
    const result = await login(username, password)
    setBusy(false)
    if (result === 'ok') void navigate({ to: redirect ?? '/' })
    else setError(failures[result])
  }
  const visit = () => {
    enterAsGuest()
    // Tamu tidak bisa mengubah pengaturan, jadi pengaturan bersama harus menggantikan sisa pengaturan di peramban ini
    usePilah.setState({ settingsVersion: 0, running: false })
    void navigate({ to: guestAllowed && redirect ? redirect : '/' })
  }

  return <div className='login-page'>
    <div aria-hidden='true' className='login-backdrop'><span/><span/><span/><span/><span/></div>
    {festive && <Snowfall dark/>}
    <main className='login-card'>
      <svg aria-hidden='true' className='login-wave login-wave-wide' viewBox='0 0 100 100' preserveAspectRatio='none'><path d='M0 0H37C39 22 58 38 58 64C58 82 51 90 48 100H0Z'/></svg>
      <svg aria-hidden='true' className='login-wave login-wave-narrow' viewBox='0 0 100 100' preserveAspectRatio='none'><path d='M0 0H100V72C78 72 66 100 40 98C22 97 14 84 0 86Z'/></svg>

      <section className='login-visual'>
        <div className='flex items-center gap-3'>
          <span className='relative grid size-11 shrink-0 place-items-center rounded-xl bg-[#173f2c] text-[#b8f0ae]'><Recycle size={25} strokeWidth={2.2}/>{festive && <SantaHat/>}</span>
          <span className='min-w-0'>
            <strong className='block truncate font-manrope text-lg leading-tight font-extrabold tracking-tight text-[#173f2c]'>{settings.appName}</strong>
            <span className='block text-xs font-medium text-[#4b6b59]'>Pemilah Sampah Otomatis</span>
          </span>
        </div>
        <LoginIllustration festive={festive}/>
        <p className='login-credit text-xs leading-relaxed text-[#4b6b59]'>© {new Date().getFullYear()} Pilah Monitor<br/>Perangkat PILAH-001</p>
      </section>

      <section className='login-panel'>
        <h1 className='font-manrope text-4xl font-extrabold tracking-tight text-white'>Login</h1>
        <p className='mt-2 text-sm leading-relaxed text-[#c5dccd]'>{guestAllowed ? 'Masuk sebagai admin untuk mengelola alat.' : 'Halaman ini khusus admin. Login untuk membukanya.'}</p>
        <form onSubmit={submit} className='mt-6 space-y-4'>
          <label className='block space-y-1.5 text-sm font-semibold text-white'><span className='block'>Username</span>
            <input required name='username' autoComplete='username' autoCapitalize='none' spellCheck={false} placeholder='Masukkan username' value={username} onChange={(event) => setUsername(event.target.value)} className='login-input'/>
          </label>
          <div className='space-y-1.5 text-sm font-semibold text-white'>
            <label htmlFor='login-password' className='block'>Kata sandi</label>
            <div className='relative'>
              <input required id='login-password' name='password' type={visible ? 'text' : 'password'} autoComplete='current-password' placeholder='Masukkan kata sandi' value={password} onChange={(event) => setPassword(event.target.value)} className='login-input !pe-12'/>
              <button type='button' aria-label={visible ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'} onClick={() => setVisible(!visible)} className='absolute inset-y-0 end-1 grid w-11 cursor-pointer place-items-center rounded-full text-[#b9d3c2] hover:text-white focus-visible:outline-2 focus-visible:outline-[#c1efa9]'>{visible ? <EyeOff size={18}/> : <Eye size={18}/>}</button>
            </div>
          </div>
          {error && <p role='alert' className='rounded-xl bg-[#5b2a2c] px-4 py-3 text-sm text-[#ffd9d5]'>{error}</p>}
          <button type='submit' disabled={busy} className='login-submit'>{busy && <LoaderCircle size={17} className='animate-spin'/>}{busy ? 'Memeriksa…' : 'Login sebagai Admin'}</button>
        </form>
        <div className='mt-6 text-center text-sm text-[#c5dccd]'>
          <p>Hanya ingin melihat data?</p>
          <button type='button' onClick={visit} className='login-guest'>Masuk sebagai Tamu<ArrowRight size={16}/></button>
        </div>
      </section>
    </main>
  </div>
}
