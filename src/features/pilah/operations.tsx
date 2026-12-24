import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Activity, Cpu, Droplets, Gauge, Pause, Play, Plus, Radar, RotateCcw, Trash2, Wifi, type LucideIcon } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from '@/components/ui/alert-dialog'
import { Capacity, Empty, Metric, PageHeading, Panel, Select, Status, WasteBadge } from './shared'
import { DEVICE_SERVO, INTAKE_DETECT_THRESHOLD_CM, clamp, classify, connections, formatDate, formatTime, number, usePilah, type ControlCommand, type Telemetry } from './service'

export function RangeField({ label, value, min = 0, max = 100, unit = '%', disabled, onChange }: { label: string; value: number; min?: number; max?: number; unit?: string; disabled?: boolean; onChange: (value: number) => void }) {
  return <label className='block min-w-0 rounded-xl border border-border px-3.5 pt-3 pb-1'>
    <span className='flex items-center justify-between gap-2 text-sm font-semibold'><span>{label}</span><span aria-hidden='true' className='shrink-0 text-primary tabular-nums'>{number(value)}{unit}</span></span>
    <input type='range' className='block h-11 w-full min-w-0 cursor-pointer accent-[#37835b] outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50' min={min} max={max} value={value} disabled={disabled} onChange={(event) => onChange(Number(event.target.value))}/>
  </label>
}

function ToggleField({ label, value, onChange, disabled }: { label: string; value: boolean; onChange: (value: boolean) => void; disabled?: boolean }) {
  return <label className='flex min-h-12 min-w-0 cursor-pointer items-center justify-between gap-3 rounded-lg border border-border px-3 text-sm font-medium'>
    <span>{label}</span><Switch aria-label={label} checked={value} onCheckedChange={onChange} disabled={disabled} className='relative shrink-0 cursor-pointer after:absolute after:-inset-y-3 after:inset-x-0 after:content-[""]'/>
  </label>
}

export function ConfirmAction({ children, title, description, onConfirm }: { children: ReactNode; title: string; description: string; onConfirm: () => void }) {
  return <AlertDialog>
    <AlertDialogTrigger asChild>{children}</AlertDialogTrigger>
    <AlertDialogContent>
      <AlertDialogHeader><AlertDialogTitle>{title}</AlertDialogTitle><AlertDialogDescription>{description}</AlertDialogDescription></AlertDialogHeader>
      <AlertDialogFooter><AlertDialogCancel className='min-h-11'>Batal</AlertDialogCancel><AlertDialogAction className='min-h-11' onClick={onConfirm}>Konfirmasi</AlertDialogAction></AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>
}

export function Monitoring() {
  const { settings, telemetry: simulation, realTelemetry, realOnline, realReported } = usePilah()
  const hasApiReading = settings.mode === 'real' && realOnline && realTelemetry !== null
  const telemetry: Telemetry = settings.mode === 'simulation' ? simulation : (realTelemetry ?? simulation)
  const moisture = settings.mode === 'real' ? (hasApiReading && realReported.moisture ? telemetry.moisture : null) : telemetry.moisture
  const intakeDistance = settings.mode === 'real'
    ? (hasApiReading && realReported.intakeDistance ? telemetry.intakeDistance : null)
    : telemetry.intakeDistance
  const intakeConnected = settings.mode === 'simulation'
    ? telemetry.ultrasonicIntake
    : hasApiReading && telemetry.ultrasonicIntake
  const updatedAt = settings.mode === 'real' ? (hasApiReading ? telemetry.timestamp : null) : telemetry.timestamp
  return <>
    <PageHeading title='Monitoring Real-Time' description='Pantau pembacaan sensor dan koneksi PILAH-001.'/>
    {settings.mode === 'real' && !hasApiReading ? <Panel title='Telemetri perangkat'><Empty text='Menunggu koneksi dari perangkat fisik.'/></Panel> : <>
      <section className='grid min-w-0 gap-3 sm:grid-cols-3' aria-label='Pembacaan langsung'>
        <Metric
  title='Kelembapan'
  value={moisture == null ? '—' : number(moisture) + '%'}
  note='Pembacaan sensor dari perangkat'
  icon={Droplets}
  tone='blue'
/>
        <Metric
          title='Deteksi Sampah'
          value={!intakeConnected ? '—' : telemetry.detected ? 'Terdeteksi' : 'Kosong'}
          note={
            !intakeConnected
              ? 'Menunggu ultrasonik sampah masuk'
              : intakeDistance !== null
                ? `${telemetry.detected ? 'Objek terdeteksi' : 'Menunggu sampah'} · ${number(intakeDistance)} cm`
                : telemetry.detected
                  ? 'Objek berada pada area sensor'
                  : 'Menunggu sampah masuk'
          }
          icon={Radar}
          tone='lime'
        />
        <Metric
  title='Pembaruan'
  value={updatedAt ? formatTime(updatedAt) : '—'}
  note={updatedAt ? formatDate(updatedAt) + ' · WIB' : 'Belum ada data API'}
  icon={Activity}
  tone='amber'
/>
      </section>
      <section className='grid min-w-0 gap-4 md:grid-cols-2'>
        <Panel title='Sensor Ultrasonik' subtitle='Pembacaan ketiga sensor ultrasonik secara real-time.'>
          <Capacity
            label='Wadah organik'
            percent={telemetry.organic}
            warningLevel={settings.warningLevel}
            distance={
              settings.mode === 'real' && hasApiReading && realReported.organicDistance
                ? telemetry.organicDistance
                : settings.depthOrganic * (1 - telemetry.organic / 100)
            }
            tone='green'
          />
          <Capacity
            label='Wadah anorganik'
            percent={telemetry.inorganic}
            warningLevel={settings.warningLevel}
            distance={
              settings.mode === 'real' && hasApiReading && realReported.inorganicDistance
                ? telemetry.inorganicDistance
                : settings.depthInorganic * (1 - telemetry.inorganic / 100)
            }
            tone='lime'
          />
          <div className='capacity-row space-y-2 rounded-xl border border-border p-3.5'>
            <div className='flex flex-wrap items-center gap-2.5'>
              <span className='tone-blue grid size-8 shrink-0 place-items-center rounded-lg'><Radar size={16}/></span>
              <span className='min-w-0 text-sm font-semibold'>Sampah masuk</span>
              <span className='ml-auto'>
                <Status
                  good={intakeConnected}
                  positive={telemetry.detected ? 'Terdeteksi' : 'Siaga'}
                  negative={settings.mode === 'simulation' || realReported.ultrasonicIntake ? 'Terputus' : 'Belum dilaporkan'}
                />
              </span>
            </div>
            <p className='text-xs text-muted-foreground'>
              {intakeDistance !== null
                ? `Jarak ultrasonik ${number(intakeDistance)} cm · Ambang deteksi ${INTAKE_DETECT_THRESHOLD_CM} cm`
                : 'Menunggu pembacaan jarak dari ultrasonik sampah masuk'}
            </p>
          </div>
        </Panel>
        <Panel title='Status Koneksi'>
          <div className='divide-y divide-border'>
  {[
    ['arduino', 'Arduino Nano'],
    ['esp32', 'ESP32'],
    ['uart', 'Komunikasi UART'],
    ['wifi', 'Koneksi WiFi'],
  ].map(([key, title]) => {
    const telemetryKey = key as keyof Telemetry
    const reportedByApi = settings.mode === 'simulation' || Boolean(realReported[telemetryKey])
    const active = settings.mode === 'simulation'
      ? Boolean(telemetry[telemetryKey])
      : hasApiReading && Boolean(telemetry[telemetryKey])

    return (
      <div
        className='flex min-h-10 items-center justify-between gap-2 py-1.5 text-sm'
        key={key}
      >
        <span>{title}</span>
        <Status
          good={active}
          positive='Aktif'
          negative={reportedByApi ? 'Terputus' : 'Belum dilaporkan'}
        />
      </div>
    )
  })}
</div>
        </Panel>
      </section>
    </>}
  </>
}

export function Simulation() {
  const { settings, telemetry, running, speed, command, setRunning, setSpeed, reset } = usePilah()
  const moistureTarget = (target: 'organic' | 'inorganic') => {
    const calibrated = target === 'organic' ? (100 + settings.threshold) / 2 : settings.threshold / 2
    return settings.dry + (settings.wet - settings.dry) * calibrated / 100
  }
  const update = (values: Partial<Telemetry>) => command({ type: 'update', values })
  const add = (target?: 'organic' | 'inorganic') => {
    command(target ? { type: 'sort', moisture: moistureTarget(target) } : { type: 'sort' })
    const row = usePilah.getState().history[0]
    if (row.success) toast.success('Sampah berhasil dipilah')
    else toast.warning('Percobaan tersimpan dengan status gagal')
  }
  return <>
    <PageHeading title='Simulasi' description='Uji sensor dan proses pemilahan melalui perangkat virtual.'/>
    {settings.mode === 'real' ? <Panel title='Simulasi dijeda'><Empty text='Pilih Mode Simulasi di Pengaturan untuk menguji perangkat virtual.'/></Panel> : <>
      <Panel title='Sesi Simulasi' subtitle='Pemilahan otomatis menambahkan aktivitas sesuai kecepatan yang dipilih.' action={<Status good={running} positive='Berjalan' negative='Dijeda'/>}>
        <div className='flex min-w-0 flex-wrap items-center gap-2'>
          <Button onClick={() => setRunning(true)} disabled={running} className='min-h-11'><Play size={16}/>Mulai Simulasi</Button>
          <Button variant='outline' onClick={() => setRunning(false)} disabled={!running} className='min-h-11'><Pause size={16}/>Jeda Simulasi</Button>
          <ConfirmAction title='Reset data simulasi?' description='Riwayat dan notifikasi simulasi akan dihapus. Kapasitas kedua wadah kembali ke 0%.' onConfirm={() => { reset(); toast.success('Data simulasi direset') }}>
            <Button variant='outline' className='min-h-11'><RotateCcw size={16}/>Reset Simulasi</Button>
          </ConfirmAction>
          <Select label='Kecepatan simulasi' value={String(speed)} onChange={(value) => setSpeed(Number(value))}><option value='5000'>Lambat · 5 detik</option><option value='2500'>Normal · 2,5 detik</option><option value='1000'>Cepat · 1 detik</option></Select>
        </div>
      </Panel>
      <section className='grid min-w-0 gap-4 lg:grid-cols-2'>
        <Panel title='Sensor dan Pemilahan' action={<WasteBadge waste={classify(telemetry, settings)}/>}>
          <RangeField label='Kelembapan mentah' value={telemetry.moisture} onChange={(moisture) => update({ moisture })}/>
          <RangeField
            label='Ultrasonik sampah masuk'
            value={telemetry.intakeDistance}
            max={50}
            unit=' cm'
            onChange={(intakeDistance) => update({
              intakeDistance,
              detected: intakeDistance > 0 && intakeDistance <= INTAKE_DETECT_THRESHOLD_CM,
            })}
          />
          <ToggleField label='Sampah terdeteksi' value={telemetry.detected} onChange={(detected) => update({ detected })}/>
          <ToggleField label='Data sensor tersedia' value={telemetry.sensor} onChange={(sensor) => update({ sensor })}/>
          <div className='flex flex-wrap gap-2'>
            <Button className='min-h-11' onClick={() => add()}><Plus size={17}/>Tambah Sampah</Button>
            <Button className='min-h-11' variant='outline' onClick={() => add('organic')}>Simulasi Organik</Button>
            <Button className='min-h-11' variant='outline' onClick={() => add('inorganic')}>Simulasi Anorganik</Button>
          </div>
          <p className='text-sm leading-relaxed text-muted-foreground'>Dalam prototipe, sampah basah dipetakan ke organik dan sampah kering ke anorganik. Kelembapan saja tidak menentukan jenis material.</p>
        </Panel>
        <Panel title='Kapasitas Wadah' subtitle='Ubah kapasitas atau jarak ultrasonik. Keduanya saling memperbarui.' action={<Button variant='outline' className='min-h-11' onClick={() => { command({ type: 'empty' }); toast.success('Kedua wadah dikosongkan') }}><Trash2 size={16}/>Kosongkan Wadah</Button>}>
          {(['organic', 'inorganic'] as const).map((key) => {
            const organic = key === 'organic'
            const depth = organic ? settings.depthOrganic : settings.depthInorganic
            const label = organic ? 'organik' : 'anorganik'
            return <div className='grid min-w-0 gap-2 sm:grid-cols-2' key={key}>
              <RangeField label={'Kapasitas ' + label} value={telemetry[key]} onChange={(level) => update({ [key]: level })}/>
              <RangeField label={'Ultrasonik ' + label} value={Math.round(depth * (1 - telemetry[key] / 100))} max={depth} unit=' cm' onChange={(distance) => update({ [key]: clamp(Math.round((1 - distance / depth) * 100)) })}/>
            </div>
          })}
        </Panel>
        <Panel title='Koneksi Virtual' subtitle='Matikan koneksi untuk menguji peringatan.'>
          <div className='grid min-w-0 gap-2 sm:grid-cols-2'>
            {connections.map(([key, title]) => <ToggleField key={key} label={title} value={telemetry[key]} onChange={(value) => update({ [key]: value })}/>)}
            <ToggleField label='Ultrasonik sampah masuk' value={telemetry.ultrasonicIntake} onChange={(ultrasonicIntake) => update({ ultrasonicIntake })}/>
          </div>
        </Panel>
        <Panel title='Aktuator Virtual'>
          <RangeField label='Sudut servo' value={telemetry.angle} max={180} unit='°' onChange={(angle) => update({ angle })}/>
          <ToggleField label='Servo operasional' value={telemetry.servo} onChange={(servo) => update({ servo })}/>
        </Panel>
      </section>
    </>}
  </>
}

const devices: { name: string; description: string; icon: LucideIcon; key: keyof Telemetry; optional?: boolean }[] = [
  { name: 'Arduino Nano', icon: Cpu, key: 'arduino', description: 'Memproses input sensor dan mengendalikan aktuator.' },
  { name: 'ESP32', icon: Wifi, key: 'esp32', description: 'Mengirim telemetri melalui jaringan WiFi.' },
  { name: 'Sensor kapasitif', icon: Droplets, key: 'sensor', description: 'Membaca kelembapan untuk klasifikasi awal.' },
  { name: 'Ultrasonik organik', icon: Radar, key: 'arduino', description: 'Mengukur permukaan isi wadah organik.' },
  { name: 'Ultrasonik anorganik', icon: Radar, key: 'arduino', description: 'Mengukur permukaan isi wadah anorganik.' },
  { name: 'Ultrasonik sampah masuk', icon: Radar, key: 'ultrasonicIntake', description: 'Mendeteksi sampah masuk secara real-time.' },
  { name: 'Servo MG996R', icon: Gauge, key: 'servo', description: 'Menggerakkan pengarah sampah ke wadah.' },
  { name: 'LCD 16×2 I2C', icon: Activity, key: 'arduino', description: 'Menampilkan pembacaan dan status perangkat.' },
]

export function Devices() {
  const { settings, telemetry, realTelemetry, realOnline, realReported } = usePilah()
  const simulated = settings.mode === 'simulation'
  const activeTelemetry = simulated ? telemetry : realTelemetry
  const deviceConnected = simulated || (realOnline && activeTelemetry !== null)
  return <>
    <PageHeading title='Manajemen Perangkat' description='Inventaris dan kondisi komponen PILAH-001.'/>
    <section className='grid min-w-0 gap-3 sm:grid-cols-2 xl:grid-cols-3'>
      {devices.map(({ name, description, icon: Icon, key, optional }) => {
        const attached = Boolean(
          deviceConnected &&
          activeTelemetry &&
          !optional &&
          activeTelemetry[key] &&
          (simulated || realReported[key] || key === 'arduino'),
        )
        const operational = attached && Boolean(activeTelemetry?.[key])
        return <Panel key={name} title={name} subtitle={description} action={<span className='tone-green grid size-10 shrink-0 place-items-center rounded-lg'><Icon size={18}/></span>}>
          <dl className='space-y-2 text-sm'>
            <div className='flex flex-wrap items-center justify-between gap-1.5'><dt className='text-muted-foreground'>Koneksi</dt><dd><Status good={attached} positive={simulated ? 'Simulasi aktif' : 'Terhubung'} negative={optional ? 'Opsional' : 'Terputus'}/></dd></div>
            <div className='flex flex-wrap items-center justify-between gap-1.5'><dt className='text-muted-foreground'>Operasional</dt><dd className='font-semibold'>{operational ? 'Aktif' : attached ? 'Siaga' : '—'}</dd></div>
            <div className='flex flex-wrap items-center justify-between gap-1.5'><dt className='text-muted-foreground'>Data terakhir</dt><dd className='font-semibold'>{attached && activeTelemetry ? formatTime(activeTelemetry.timestamp) + ' WIB' : '—'}</dd></div>
            {name === 'Ultrasonik sampah masuk' && attached && activeTelemetry && (simulated || realReported.intakeDistance) && (
              <div className='flex flex-wrap items-center justify-between gap-1.5'>
                <dt className='text-muted-foreground'>Jarak terbaca</dt>
                <dd className='font-semibold tabular-nums'>{number(activeTelemetry.intakeDistance)} cm ({activeTelemetry.detected ? 'Terdeteksi' : 'Kosong'})</dd>
              </div>
            )}
          </dl>
        </Panel>
      })}
    </section>
  </>
}

export function Control() {
  const mode = usePilah((state) => state.settings.mode)
  return <>
    <PageHeading title='Kontrol Perangkat' description='Atur mode operasi dan servo PILAH-001.'/>
    {mode === 'simulation' ? <SimulatedControl/> : <DeviceControl/>}
  </>
}

function SimulatedControl() {
  const { telemetry, command } = usePilah()
  const servoControl = !telemetry.automatic && telemetry.arduino && telemetry.servo
  const update = (values: Partial<Telemetry>) => command({ type: 'update', values })
  return <section className='grid min-w-0 gap-4 md:grid-cols-2'>
    <Panel title='Mode Operasi' subtitle='Pilih manual untuk mengubah posisi servo secara langsung.' action={<Status good positive='Simulasi aktif' negative='Koneksi diperlukan'/>}>
      <div className='flex flex-wrap gap-2' role='group' aria-label='Mode operasi'>
        <Button aria-pressed={telemetry.automatic} variant={telemetry.automatic ? 'default' : 'outline'} onClick={() => update({ automatic: true })} className='min-h-11'>Otomatis</Button>
        <Button aria-pressed={!telemetry.automatic} variant={!telemetry.automatic ? 'default' : 'outline'} onClick={() => update({ automatic: false })} className='min-h-11'>Manual</Button>
      </div>
    </Panel>
    <Panel title='Servo MG996R'>
      <RangeField label='Sudut servo' value={telemetry.angle} max={180} unit='°' disabled={!servoControl} onChange={(angle) => update({ angle })}/>
      <div className='flex flex-wrap gap-2'><Button variant='outline' className='min-h-11' disabled={!servoControl} onClick={() => update({ angle: 145 })}>Buka Servo</Button><Button variant='outline' className='min-h-11' disabled={!servoControl} onClick={() => update({ angle: 90 })}>Tutup Servo</Button></div>
    </Panel>
    <Panel title='Reset Sistem' subtitle='Mulai ulang koneksi dan aktuator dengan mempertahankan riwayat pemilahan.'>
      <ConfirmAction title='Mulai ulang perangkat?' description='Aktuator dan status koneksi akan kembali ke pengaturan awal.' onConfirm={() => { if (command({ type: 'restart' })) toast.success('Perangkat virtual dimulai ulang') }}>
        <Button variant='outline' className='min-h-11 self-start'><RotateCcw size={16}/>Reset Sistem</Button>
      </ConfirmAction>
    </Panel>
  </section>
}

const controlFailures = {
  'wrong-password': 'Kata sandi admin salah. Perintah tidak dikirim.',
  'not-configured': 'PILAH_ADMIN_PASSWORD belum dipasang di Vercel, jadi alat belum bisa dikendalikan.',
  failed: 'Perintah gagal dikirim. Periksa koneksi internet, lalu coba lagi.',
} as const
/** Alat biasanya mengikuti perintah dalam beberapa detik. Setelah selang ini kemungkinan ada masalah kabel. */
const RESPONSE_TIMEOUT_MS = 25000
/** Geseran dikirim setelah penggeser diam sebentar, bukan pada setiap derajat. */
const SLIDER_DELAY_MS = 400

function DeviceControl() {
  const { realTelemetry, realOnline, realReported, deviceControl, adminPassword, controlDevice, setAdminPassword } = usePilah()
  const [busy, setBusy] = useState(false)
  const [draftAngle, setDraftAngle] = useState<number | null>(null)
  const timer = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(timer.current), [])

  const telemetry = realOnline ? realTelemetry : null
  // Hanya kode Nano dan ESP32 yang mendukung kendali web yang melaporkan mode
  const supported = telemetry !== null && Boolean(realReported.automatic)
  const automatic = deviceControl?.automatic ?? telemetry?.automatic ?? true
  const angle = draftAngle ?? deviceControl?.angle ?? 90
  const followed = !deviceControl || (telemetry !== null && telemetry.timestamp >= deviceControl.updatedAt
    && telemetry.automatic === deviceControl.automatic && (deviceControl.automatic || telemetry.angle === deviceControl.angle))
  const waiting = supported && !followed
  const overdue = waiting && telemetry.timestamp - deviceControl!.updatedAt > RESPONSE_TIMEOUT_MS
  const enabled = supported && Boolean(adminPassword) && !busy
  const servoEnabled = enabled && !automatic

  const send = async (command: ControlCommand) => {
    window.clearTimeout(timer.current)
    setBusy(true)
    const result = await controlDevice(command, adminPassword)
    setBusy(false)
    setDraftAngle(null)
    if (result !== 'sent') toast.error(controlFailures[result])
    else if (command.type === 'restart') toast.success('Perintah terkirim. Alat mulai ulang dalam beberapa detik.')
  }
  const slide = (next: number) => {
    setDraftAngle(next)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => void send({ type: 'servo', angle: next }), SLIDER_DELAY_MS)
  }
  const message = !telemetry ? 'Alat belum terhubung. Nyalakan alat dan pastikan ESP32 tersambung ke WiFi.'
    : !supported ? 'Alat terhubung, tetapi kodenya belum mendukung kendali dari web. Unggah kode ESP32 dan Nano terbaru.'
      : overdue ? 'Alat belum mengikuti perintah. Periksa kabel GPIO17 ESP32 → LV3/HV3 → D2 Nano.'
        : waiting ? 'Menunggu alat menjalankan perintah…'
          : !adminPassword ? 'Alat siap. Isi kata sandi admin di bawah untuk mengaktifkan tombol.'
            : automatic ? 'Alat memilah sendiri.' : 'Alat mengikuti kendali manual dan tidak memilah sendiri.'

  return <section className='grid min-w-0 gap-4 md:grid-cols-2'>
    <Panel title='Mode Operasi' subtitle='Pilih manual untuk mengubah posisi servo secara langsung. Mode kembali otomatis setelah 10 menit tanpa perintah.' action={<Status good={supported} positive='Siap dikendalikan' negative={telemetry ? 'Kode alat lama' : 'Koneksi diperlukan'}/>}>
      <div className='flex flex-wrap gap-2' role='group' aria-label='Mode operasi'>
        <Button aria-pressed={automatic} disabled={!enabled} variant={automatic ? 'default' : 'outline'} onClick={() => void send({ type: 'mode', automatic: true })} className='min-h-11'>Otomatis</Button>
        <Button aria-pressed={!automatic} disabled={!enabled} variant={!automatic ? 'default' : 'outline'} onClick={() => void send({ type: 'mode', automatic: false })} className='min-h-11'>Manual</Button>
      </div>
      <p role='status' className='text-sm leading-relaxed text-muted-foreground'>{message}</p>
    </Panel>
    <Panel title='Servo MG996R' subtitle='Aktif dalam mode manual. Servo bergerak beberapa detik setelah perintah dikirim.'>
      <RangeField label='Sudut servo' value={angle} min={DEVICE_SERVO.organic} max={DEVICE_SERVO.inorganic} unit='°' disabled={!servoEnabled} onChange={slide}/>
      <div className='flex flex-wrap gap-2'>
        <Button variant='outline' className='min-h-11' disabled={!servoEnabled} onClick={() => void send({ type: 'servo', angle: DEVICE_SERVO.organic })}>Buka ke Organik</Button>
        <Button variant='outline' className='min-h-11' disabled={!servoEnabled} onClick={() => void send({ type: 'servo', angle: DEVICE_SERVO.inorganic })}>Buka ke Anorganik</Button>
        <Button variant='outline' className='min-h-11' disabled={!servoEnabled} onClick={() => void send({ type: 'servo', angle: 90 })}>Tutup Servo</Button>
      </div>
    </Panel>
    <Panel title='Reset Sistem' subtitle='Mulai ulang ESP32 dan Nano dengan mempertahankan riwayat pemilahan.'>
      <ConfirmAction title='Mulai ulang alat?' description='Servo kembali ke tengah, mode kembali otomatis, dan koneksi terputus sebentar.' onConfirm={() => void send({ type: 'restart' })}>
        <Button variant='outline' className='min-h-11 self-start' disabled={!enabled}><RotateCcw size={16}/>Reset Sistem</Button>
      </ConfirmAction>
    </Panel>
    <Panel title='Kata Sandi Admin' subtitle='Diperlukan agar hanya kamu yang bisa menggerakkan alat. Isi sekali sampai halaman dimuat ulang.'>
      <label className='block space-y-1.5 text-sm font-semibold'><span className='block'>Kata sandi admin</span><Input type='password' autoComplete='current-password' value={adminPassword} onChange={(event) => setAdminPassword(event.target.value)} className='min-h-11 w-full'/></label>
    </Panel>
  </section>
}
