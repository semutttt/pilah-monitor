import { chartSeries, dateKey, formatDate, formatTime, number, rangeBounds, summarize, wasteNames, type Mode, type Period, type Range, type SortingRecord } from './service'
import { buildWorkbook, columnName, type Cell, type Sheet, type Style } from './xlsx'

const INK = '172921'
const MUTED = '53675D'
const LINE = 'DFE8E0'
const BANNER = '173F2C'
const PRIMARY = '236746'
const ORGANIC = '23774F'
const INORGANIC = 'A9D584'
const DAY = 864e5
const WIB = 7 * 36e5

const HISTORY_SHEET = 'Riwayat Pemilahan'
const HISTORY_HEADER = 5
const HISTORY_COLUMNS = ['ID transaksi', 'Tanggal', 'Waktu WIB', 'Jenis', 'Kelembapan', 'Klasifikasi', 'Status', 'Servo']
const COUNT = '#,##0;-#,##0;"–"'
const PERCENT = '0.0%'
const periodNames: Record<Period, string> = { day: 'Hari ini', week: '7 hari terakhir', month: '30 hari terakhir', custom: 'Rentang pilihan' }

/** Tanggal seri Excel dalam waktu WIB. */
const serial = (timestamp: number) => (timestamp + WIB) / DAY + 25569
const exportedAt = (now: number) => `Diekspor ${formatDate(now)}, ${formatTime(now)} WIB`

function periodText(records: SortingRecord[], range: Range) {
  const { first, last } = rangeBounds(range)
  const times = records.map(({ timestamp }) => timestamp)
  const start = Number.isFinite(first) ? first : times.reduce((a, b) => Math.min(a, b))
  const end = Number.isFinite(last) ? last - 1 : times.reduce((a, b) => Math.max(a, b))
  const name = range.period === 'custom' && !range.start && !range.end ? 'Semua data' : periodNames[range.period]
  const dates = formatDate(start) === formatDate(end) ? formatDate(start) : `${formatDate(start)} – ${formatDate(end)}`
  return `${name}  ·  ${dates}`
}

function createSheet(base: Omit<Sheet, 'cells' | 'merges'>) {
  const sheet = { ...base, cells: new Map<string, Cell>(), merges: [] as string[] }
  const set = (column: number, row: number, cell: Cell) => sheet.cells.set(columnName(column) + row, cell)
  return {
    sheet, set,
    /** Mengisi satu baris dari kolom awal hingga akhir dan menggabungkannya. */
    span(first: number, last: number, row: number, cell: Cell) {
      for (let column = first; column <= last; column++) set(column, row, column === first ? cell : { style: cell.style })
      sheet.merges.push(`${columnName(first)}${row}:${columnName(last)}${row}`)
    },
  }
}

function banner({ span }: ReturnType<typeof createSheet>, title: string, left: string, right: string, split: number, last: number) {
  const style: Style = { fill: BANNER, color: 'FFFFFF', align: 'left', indent: 1 }
  span(1, last, 2, { value: title, style: { ...style, bold: true, size: 18, valign: 'bottom' } })
  span(1, split, 3, { value: left, style: { ...style, color: 'D6EBDA' } })
  span(split + 1, last, 3, { value: right, style: { ...style, color: 'D6EBDA', align: 'right' } })
}

const headerStyle: Style = { bold: true, color: 'FFFFFF', fill: PRIMARY }
const rowStyle: Style = { bottom: { color: LINE } }
const totalStyle: Style = { bold: true, fill: 'E4F3E8', top: { color: PRIMARY } }

function historySheet(records: SortingRecord[], range: Range, now: number): Sheet {
  const layout = createSheet({
    name: HISTORY_SHEET, tabColor: INORGANIC,
    widths: [2, 19, 16, 15, 17, 16, 16, 14, 12, 2],
    heights: { 1: 9, 2: 32, 3: 22, 4: 9, [HISTORY_HEADER]: 26 },
    freezeRows: HISTORY_HEADER,
  })
  const { sheet, set } = layout
  banner(layout, 'Riwayat Pemilahan', periodText(records, range), `${number(records.length)} transaksi  ·  ${exportedAt(now)}`, 4, 8)
  HISTORY_COLUMNS.forEach((value, index) => set(index + 1, HISTORY_HEADER, { value, style: { ...headerStyle, align: index ? 'center' : 'left', indent: index ? 0 : 1 } }))

  const center: Style = { ...rowStyle, align: 'center' }
  const styles: Style[] = [
    { ...rowStyle, bold: true, indent: 1, align: 'left' },
    { ...center, format: '[$-421]dd mmm yyyy' }, { ...center, format: 'hh:mm:ss' }, center,
    { ...center, format: PERCENT }, center, center, { ...center, format: '0"°"' },
  ]
  records.forEach((record, index) => {
    const date = serial(record.timestamp)
    const values = [
      record.id, Math.floor(date), date % 1, wasteNames[record.waste],
      record.moisture === null ? '–' : record.moisture / 100,
      record.waste === 'organic' ? 'Basah' : record.waste === 'inorganic' ? 'Kering' : 'Tidak valid',
      record.success ? 'Berhasil' : 'Gagal', record.servo,
    ]
    values.forEach((value, column) => set(column + 1, HISTORY_HEADER + 1 + index, { value, style: styles[column] }))
  })
  const last = HISTORY_HEADER + records.length
  sheet.table = { name: 'RiwayatPemilahan', range: `B${HISTORY_HEADER}:I${last}`, columns: HISTORY_COLUMNS }
  sheet.rules = [
    { range: `E${HISTORY_HEADER + 1}:E${last}`, equals: wasteNames.organic, color: '246144', fill: 'E4F3E8' },
    { range: `E${HISTORY_HEADER + 1}:E${last}`, equals: wasteNames.inorganic, color: '4A641F', fill: 'EDF4DC' },
    { range: `E${HISTORY_HEADER + 1}:E${last}`, equals: wasteNames.unknown, color: '845619', fill: 'F9EFD9' },
    { range: `H${HISTORY_HEADER + 1}:H${last}`, equals: 'Gagal', color: '9C3536', fill: 'FCE7E5' },
  ]
  return sheet
}

function summarySheet(records: SortingRecord[], range: Range, mode: Mode, now: number): Sheet {
  const layout = createSheet({
    name: 'Ringkasan', tabColor: PRIMARY,
    widths: [2, 18, 14, 14, 14, 16, 3, 16, 14, 14, 2],
    heights: { 1: 9, 2: 34, 3: 22, 4: 12, 5: 24, 6: 36, 7: 22, 8: 12, 9: 24, 24: 12, 25: 24 },
    landscape: true, onePage: true,
  })
  const { sheet, set, span } = layout
  const totals = summarize(records)
  const average = (sum: number, samples = records.length) => samples ? sum / samples / 100 : '–'
  const column = (letter: string) => `'${HISTORY_SHEET}'!$${letter}$${HISTORY_HEADER + 1}:$${letter}$${HISTORY_HEADER + records.length}`
  const succeeded = `${column('H')},"Berhasil"`

  banner(layout, 'Laporan Pemilahan Sampah', periodText(records, range), `Pilah Monitor  ·  ${exportedAt(now)}`, 5, 9)

  const cards = [
    { from: 1, to: 2, label: 'Berhasil Dipilah', value: totals.success, formula: `COUNTIFS(${succeeded})`, format: '#,##0', note: `dari ${number(records.length)} percobaan`, fill: 'E4F3E8', color: '246144' },
    { from: 3, to: 4, label: 'Rata-rata Wadah Organik', value: average(totals.organicLevel, totals.organicSamples), format: PERCENT, note: 'terisi saat pemilahan', fill: 'F9EFD9', color: '845619' },
    { from: 5, to: 7, label: 'Rata-rata Wadah Anorganik', value: average(totals.inorganicLevel, totals.inorganicSamples), format: PERCENT, note: 'terisi saat pemilahan', fill: 'E4EFF4', color: '345C70' },
    { from: 8, to: 9, label: 'Koneksi Aktif', value: average(totals.availability), format: PERCENT, note: 'rata-rata saat pemilahan', fill: 'EDF4DC', color: '4A641F' },
  ]
  for (const { from, to, label, value, formula, format, note, fill, color } of cards) {
    const style: Style = { fill, color, align: 'center' }
    span(from, to, 5, { value: label, style: { ...style, bold: true, valign: 'bottom' } })
    span(from, to, 6, { value, formula, style: { ...style, color: INK, bold: true, size: 22, format } })
    span(from, to, 7, { value: note, style: { ...style, size: 9, valign: 'top' } })
  }

  const section: Style = { bold: true, size: 13, color: PRIMARY }
  span(1, 5, 9, { value: 'Tren Pemilahan', style: section })
  span(7, 9, 9, { value: 'Komposisi Sampah', style: section })

  const top = 25
  const header = (first: number, labels: string[]) => labels.forEach((value, index) => set(first + index, top, { value, style: { ...headerStyle, align: index ? 'center' : 'left', indent: index ? 0 : 1 } }))
  const label = (style: Style): Style => ({ ...style, align: 'left', indent: 1 })
  const figure = (style: Style, format: string): Style => ({ ...style, align: 'center', format })

  const series = chartSeries(records, range)
  header(1, ['Interval', wasteNames.organic, wasteNames.inorganic, 'Total', 'Koneksi aktif'])
  series.forEach((bucket, index) => {
    const row = top + 1 + index
    set(1, row, { value: bucket.interval, style: label(rowStyle) })
    set(2, row, { value: bucket.organic, style: figure(rowStyle, COUNT) })
    set(3, row, { value: bucket.inorganic, style: figure(rowStyle, COUNT) })
    set(4, row, { value: bucket.organic + bucket.inorganic, formula: `C${row}+D${row}`, style: figure({ ...rowStyle, bold: true }, COUNT) })
    set(5, row, { value: bucket.samples ? bucket.availability / bucket.samples / 100 : '–', style: figure(rowStyle, PERCENT) })
  })
  const end = top + series.length
  const sum = (letter: string) => `SUM(${letter}${top + 1}:${letter}${end})`
  set(1, end + 1, { value: 'Total', style: label(totalStyle) })
  set(2, end + 1, { value: totals.organic, formula: sum('C'), style: figure(totalStyle, COUNT) })
  set(3, end + 1, { value: totals.inorganic, formula: sum('D'), style: figure(totalStyle, COUNT) })
  set(4, end + 1, { value: totals.organic + totals.inorganic, formula: sum('E'), style: figure(totalStyle, COUNT) })
  set(5, end + 1, { value: average(totals.availability), style: figure(totalStyle, PERCENT) })

  header(7, ['Jenis sampah', 'Jumlah', 'Persentase'])
  const classified = totals.organic + totals.inorganic
  const kinds = ['organic', 'inorganic'] as const
  kinds.forEach((kind, index) => {
    const row = top + 1 + index
    set(7, row, { value: wasteNames[kind], style: label(rowStyle) })
    set(8, row, { value: totals[kind], formula: `COUNTIFS(${column('E')},"${wasteNames[kind]}",${succeeded})`, style: figure(rowStyle, COUNT) })
    set(9, row, { value: classified ? totals[kind] / classified : 0, formula: `IF(I$${top + 3}=0,0,I${row}/I$${top + 3})`, style: figure(rowStyle, PERCENT) })
  })
  set(7, top + 3, { value: 'Total', style: label(totalStyle) })
  set(8, top + 3, { value: classified, formula: `SUM(I${top + 1}:I${top + 2})`, style: figure(totalStyle, COUNT) })
  set(9, top + 3, { value: classified ? 1 : 0, formula: `SUM(J${top + 1}:J${top + 2})`, style: figure(totalStyle, PERCENT) })

  const note = end + 3
  sheet.heights = { ...sheet.heights, [end + 2]: 10 }
  span(1, 9, note, { value: `Data dari ${mode === 'simulation' ? 'mode simulasi' : 'perangkat fisik PILAH-001'}. Jumlah hanya menghitung pemilahan yang berhasil; rincian setiap transaksi ada di lembar ${HISTORY_SHEET}.`, style: { size: 9, color: MUTED } })

  sheet.charts = [
    {
      kind: 'column', title: 'Tren pemilahan organik dan anorganik', from: [1, 9], to: [6, 23],
      categories: `Ringkasan!$B$${top + 1}:$B$${end}`, labels: series.map(({ interval }) => interval),
      series: [
        { name: wasteNames.organic, values: `Ringkasan!$C$${top + 1}:$C$${end}`, color: ORGANIC, cache: series.map(({ organic }) => organic) },
        { name: wasteNames.inorganic, values: `Ringkasan!$D$${top + 1}:$D$${end}`, color: INORGANIC, cache: series.map(({ inorganic }) => inorganic) },
      ],
    },
    {
      kind: 'doughnut', title: 'Komposisi sampah organik dan anorganik', from: [7, 9], to: [10, 23],
      categories: `Ringkasan!$H$${top + 1}:$H$${top + 2}`, labels: kinds.map((kind) => wasteNames[kind]),
      series: [{ name: 'Jumlah', values: `Ringkasan!$I$${top + 1}:$I$${top + 2}`, color: ORGANIC, cache: kinds.map((kind) => totals[kind]) }],
      pointColors: [{ fill: ORGANIC, text: 'FFFFFF' }, { fill: INORGANIC, text: INK }],
    },
  ]
  return sheet
}

function download(name: string, sheets: Sheet[], title: string, now: number) {
  const type = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  const url = URL.createObjectURL(new Blob([buildWorkbook(sheets, title)], { type }))
  const link = document.createElement('a')
  link.href = url
  link.download = `${name}-${dateKey(now)}.xlsx`
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

const fileName = (name: string, mode: Mode) => mode === 'real' ? name + '-alat' : name

/** Kedua ekspor membutuhkan sedikitnya satu transaksi. */
export function exportReport(records: SortingRecord[], range: Range, mode: Mode, now = Date.now()) {
  download(fileName('pilah-laporan', mode), [summarySheet(records, range, mode, now), historySheet(records, range, now)], 'Laporan Pemilahan Sampah', now)
}
export function exportHistory(records: SortingRecord[], range: Range, mode: Mode, now = Date.now()) {
  download(fileName('pilah-riwayat', mode), [historySheet(records, range, now)], 'Riwayat Pemilahan', now)
}
