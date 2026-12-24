import { strToU8, zipSync } from 'fflate'

/** Penulis berkas .xlsx kecil: gaya sel, tabel, format bersyarat, dan grafik asli Excel. */

type Edge = { color: string; style?: 'thin' | 'medium' }
export type Style = {
  bold?: boolean
  size?: number
  color?: string
  fill?: string
  align?: 'left' | 'center' | 'right'
  valign?: 'top' | 'center' | 'bottom'
  wrap?: boolean
  indent?: number
  format?: string
  top?: Edge
  bottom?: Edge
}
export type Cell = { value?: string | number | null; formula?: string; style?: Style }
type Rule = { range: string; equals: string; color: string; fill: string }
type Series = { name: string; values: string; color: string; cache: number[] }
export type Chart = {
  kind: 'column' | 'doughnut'
  /** Kolom dan baris berbasis nol; `to` adalah sel tepat setelah grafik. */
  from: [column: number, row: number]
  to: [column: number, row: number]
  title: string
  categories: string
  labels: string[]
  series: Series[]
  pointColors?: { fill: string; text: string }[]
}
export type Sheet = {
  name: string
  tabColor: string
  widths: number[]
  heights?: Record<number, number>
  cells: Map<string, Cell>
  merges?: string[]
  rules?: Rule[]
  table?: { name: string; range: string; columns: string[] }
  charts?: Chart[]
  freezeRows?: number
  landscape?: boolean
  /** Muat satu halaman penuh, bukan hanya selebar halaman. */
  onePage?: boolean
}

const FONT = 'Arial'
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const PACKAGE = 'http://schemas.openxmlformats.org/package/2006'
const DRAWING = 'http://schemas.openxmlformats.org/drawingml/2006'
const CONTENT = 'application/vnd.openxmlformats-officedocument.'

const escape = (text: string) => text
  // eslint-disable-next-line no-control-regex
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const quote = (sheet: string) => `'${sheet.replace(/'/g, "''")}'`

export function columnName(column: number): string {
  return (column >= 26 ? columnName(Math.floor(column / 26) - 1) : '') + String.fromCharCode(65 + column % 26)
}
function position(address: string): [row: number, column: number] {
  const [, letters, row] = /^([A-Z]+)(\d+)$/.exec(address)!
  return [Number(row), [...letters].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0)]
}

/** Menyimpan setiap potongan XML sekali dan mengembalikan indeksnya. */
function registry(initial: string[] = []) {
  const items = [...initial]
  const indexes = new Map(items.map((item, index) => [item, index]))
  return {
    items,
    add(item: string) {
      const known = indexes.get(item)
      if (known !== undefined) return known
      indexes.set(item, items.length)
      return items.push(item) - 1
    },
  }
}

function createStyles() {
  const font = (style: Style) => `<font>${style.bold ? '<b/>' : ''}<sz val="${style.size ?? 10}"/><color rgb="FF${style.color ?? '172921'}"/><name val="${FONT}"/><family val="2"/></font>`
  const solid = (color: string) => `<fill><patternFill patternType="solid"><fgColor rgb="FF${color}"/><bgColor rgb="FF${color}"/></patternFill></fill>`
  const edge = (name: string, value?: Edge) => value ? `<${name} style="${value.style ?? 'thin'}"><color rgb="FF${value.color}"/></${name}>` : `<${name}/>`
  const fonts = registry([font({})])
  const fills = registry(['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'])
  const borders = registry(['<border><left/><right/><top/><bottom/><diagonal/></border>'])
  const formats = registry()
  const cells = registry(['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'])
  const stripe = `<dxf>${solid('F5F8F5')}</dxf>`
  const differences = registry([stripe])
  const list = (tag: string, items: string[]) => items.length ? `<${tag} count="${items.length}">${items.join('')}</${tag}>` : ''
  return {
    cell(style: Style) {
      const formatId = style.format ? 164 + formats.add(style.format) : 0
      const alignment = `<alignment${style.align ? ` horizontal="${style.align}"` : ''} vertical="${style.valign ?? 'center'}"${style.wrap ? ' wrapText="1"' : ''}${style.indent ? ` indent="${style.indent}"` : ''}/>`
      const border = `<border><left/><right/>${edge('top', style.top)}${edge('bottom', style.bottom)}<diagonal/></border>`
      return cells.add(`<xf numFmtId="${formatId}" fontId="${fonts.add(font(style))}" fillId="${style.fill ? fills.add(solid(style.fill)) : 0}" borderId="${borders.add(border)}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">${alignment}</xf>`)
    },
    rule: ({ color, fill }: Rule) => differences.add(`<dxf><font><b/><color rgb="FF${color}"/></font>${solid(fill)}</dxf>`),
    xml: () => `${HEAD}<styleSheet xmlns="${MAIN}">`
      + list('numFmts', formats.items.map((code, index) => `<numFmt numFmtId="${164 + index}" formatCode="${escape(code)}"/>`))
      + list('fonts', fonts.items) + list('fills', fills.items) + list('borders', borders.items)
      + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
      + list('cellXfs', cells.items)
      + '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>'
      + list('dxfs', differences.items)
      + '<tableStyles count="1" defaultTableStyle="TableStyleMedium9" defaultPivotStyle="PivotStyleLight16"><tableStyle name="Pilah" pivot="0" count="1"><tableStyleElement type="secondRowStripe" dxfId="0"/></tableStyle></tableStyles>'
      + '</styleSheet>',
  }
}

function chartXml(chart: Chart) {
  const text = (color: string, bold = false) => `<c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="900" b="${bold ? 1 : 0}"><a:solidFill><a:srgbClr val="${color}"/></a:solidFill><a:latin typeface="${FONT}"/></a:defRPr></a:pPr><a:endParaRPr lang="id-ID"/></a:p></c:txPr>`
  const solid = (color: string, line = '<a:ln><a:noFill/></a:ln>') => `<c:spPr><a:solidFill><a:srgbClr val="${color}"/></a:solidFill>${line}</c:spPr>`
  const points = (values: (string | number)[]) => `<c:ptCount val="${values.length}"/>${values.map((value, index) => `<c:pt idx="${index}"><c:v>${escape(String(value))}</c:v></c:pt>`).join('')}`
  const show = (percent: boolean) => `<c:showLegendKey val="0"/><c:showVal val="0"/><c:showCatName val="0"/><c:showSerName val="0"/><c:showPercent val="${percent ? 1 : 0}"/><c:showBubbleSize val="0"/>`
  const categories = `<c:cat><c:strRef><c:f>${escape(chart.categories)}</c:f><c:strCache>${points(chart.labels)}</c:strCache></c:strRef></c:cat>`
  const column = chart.kind === 'column'
  const series = chart.series.map((item, index) => `<c:ser><c:idx val="${index}"/><c:order val="${index}"/><c:tx><c:v>${escape(item.name)}</c:v></c:tx>`
    + (column ? `${solid(item.color)}<c:invertIfNegative val="0"/>` : '')
    + (chart.pointColors ?? []).map(({ fill }, point) => `<c:dPt><c:idx val="${point}"/><c:bubble3D val="0"/>${solid(fill, '<a:ln w="19050"><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill></a:ln>')}</c:dPt>`).join('')
    + (chart.pointColors ? `<c:dLbls>${chart.pointColors.map(({ text: color }, point) => `<c:dLbl><c:idx val="${point}"/>${item.cache[point] ? `<c:numFmt formatCode="0%" sourceLinked="0"/><c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr>${text(color, true)}${show(true)}` : '<c:delete val="1"/>'}</c:dLbl>`).join('')}${show(true)}<c:showLeaderLines val="0"/></c:dLbls>` : '')
    + `${categories}<c:val><c:numRef><c:f>${escape(item.values)}</c:f><c:numCache><c:formatCode>General</c:formatCode>${points(item.cache)}</c:numCache></c:numRef></c:val></c:ser>`).join('')
  const plot = column
    ? `<c:barChart><c:barDir val="col"/><c:grouping val="stacked"/><c:varyColors val="0"/>${series}<c:gapWidth val="60"/><c:overlap val="100"/><c:axId val="50010001"/><c:axId val="50010002"/></c:barChart>`
      + `<c:catAx><c:axId val="50010001"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="b"/><c:numFmt formatCode="General" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/><c:spPr><a:ln><a:solidFill><a:srgbClr val="B9C9BD"/></a:solidFill></a:ln></c:spPr>${text('53675D')}<c:crossAx val="50010002"/><c:crosses val="autoZero"/><c:auto val="0"/><c:lblAlgn val="ctr"/><c:lblOffset val="100"/><c:noMultiLvlLbl val="0"/></c:catAx>`
      + `<c:valAx><c:axId val="50010002"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="l"/><c:majorGridlines><c:spPr><a:ln><a:solidFill><a:srgbClr val="DFE8E0"/></a:solidFill></a:ln></c:spPr></c:majorGridlines><c:numFmt formatCode="#,##0" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/><c:spPr><a:ln><a:noFill/></a:ln></c:spPr>${text('53675D')}<c:crossAx val="50010001"/><c:crosses val="autoZero"/><c:crossBetween val="between"/></c:valAx>`
    : `<c:doughnutChart><c:varyColors val="1"/>${series}<c:firstSliceAng val="0"/><c:holeSize val="58"/></c:doughnutChart>`
  return `${HEAD}<c:chartSpace xmlns:c="${DRAWING}/chart" xmlns:a="${DRAWING}/main" xmlns:r="${REL}"><c:roundedCorners val="0"/><c:chart><c:autoTitleDeleted val="1"/><c:plotArea><c:layout/>${plot}</c:plotArea><c:legend><c:legendPos val="${column ? 't' : 'b'}"/><c:overlay val="0"/>${text('172921')}</c:legend><c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart>${solid('FFFFFF', '<a:ln w="9525"><a:solidFill><a:srgbClr val="DFE8E0"/></a:solidFill></a:ln>')}</c:chartSpace>`
}

const relationships = (items: [type: string, target: string][]) => `${HEAD}<Relationships xmlns="${PACKAGE}/relationships">${items.map(([type, target], index) => `<Relationship Id="rId${index + 1}" Type="${type}" Target="${target}"/>`).join('')}</Relationships>`

export function buildWorkbook(sheets: Sheet[], title: string): Uint8Array<ArrayBuffer> {
  const styles = createStyles()
  const strings = registry()
  const files: Record<string, string> = {}
  const types: [path: string, type: string][] = []
  const add = (path: string, type: string, xml: string) => { files[path] = xml; types.push([path, CONTENT + type]) }
  let chartCount = 0
  let tableCount = 0
  let drawingCount = 0

  sheets.forEach((sheet, index) => {
    const rows = new Map<number, [column: number, xml: string][]>()
    for (const row of Object.keys(sheet.heights ?? {})) rows.set(Number(row), [])
    for (const [address, { value, formula, style }] of sheet.cells) {
      const [row, column] = position(address)
      const attributes = `r="${address}" s="${style ? styles.cell(style) : 0}"`
      const content = formula ? `<c ${attributes}><f>${escape(formula)}</f><v>${value ?? 0}</v></c>`
        : typeof value === 'number' && Number.isFinite(value) ? `<c ${attributes}><v>${value}</v></c>`
          : typeof value === 'string' ? `<c ${attributes} t="s"><v>${strings.add(value)}</v></c>` : `<c ${attributes}/>`
      if (!rows.has(row)) rows.set(row, [])
      rows.get(row)!.push([column, content])
    }
    const data = [...rows].sort(([a], [b]) => a - b).map(([row, cells]) => {
      const height = sheet.heights?.[row]
      return `<row r="${row}"${height ? ` ht="${height}" customHeight="1"` : ''}>${cells.sort(([a], [b]) => a - b).map(([, xml]) => xml).join('')}</row>`
    }).join('')

    const links: [string, string][] = []
    let tail = ''
    if (sheet.charts?.length) {
      const drawing = ++drawingCount
      const chartLinks: [string, string][] = []
      const anchors = sheet.charts.map((chart, position) => {
        const id = ++chartCount
        add(`xl/charts/chart${id}.xml`, 'drawingml.chart+xml', chartXml(chart))
        chartLinks.push([`${REL}/chart`, `../charts/chart${id}.xml`])
        const corner = (tag: string, [column, row]: [number, number]) => `<xdr:${tag}><xdr:col>${column}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${row}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:${tag}>`
        return `<xdr:twoCellAnchor>${corner('from', chart.from)}${corner('to', chart.to)}<xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="${position + 2}" name="${escape(chart.title)}" descr="${escape(chart.title)}"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr><xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm><a:graphic><a:graphicData uri="${DRAWING}/chart"><c:chart xmlns:c="${DRAWING}/chart" xmlns:r="${REL}" r:id="rId${position + 1}"/></a:graphicData></a:graphic></xdr:graphicFrame><xdr:clientData/></xdr:twoCellAnchor>`
      }).join('')
      add(`xl/drawings/drawing${drawing}.xml`, 'drawing+xml', `${HEAD}<xdr:wsDr xmlns:xdr="${DRAWING}/spreadsheetDrawing" xmlns:a="${DRAWING}/main">${anchors}</xdr:wsDr>`)
      files[`xl/drawings/_rels/drawing${drawing}.xml.rels`] = relationships(chartLinks)
      links.push([`${REL}/drawing`, `../drawings/drawing${drawing}.xml`])
      tail += `<drawing r:id="rId${links.length}"/>`
    }
    if (sheet.table) {
      const id = ++tableCount
      const { name, range, columns } = sheet.table
      add(`xl/tables/table${id}.xml`, 'spreadsheetml.table+xml', `${HEAD}<table xmlns="${MAIN}" id="${id}" name="${name}" displayName="${name}" ref="${range}" totalsRowShown="0"><autoFilter ref="${range}"/><tableColumns count="${columns.length}">${columns.map((column, position) => `<tableColumn id="${position + 1}" name="${escape(column)}"/>`).join('')}</tableColumns><tableStyleInfo name="Pilah" showFirstColumn="0" showLastColumn="0" showRowStripes="1" showColumnStripes="0"/></table>`)
      links.push([`${REL}/table`, `../tables/table${id}.xml`])
      tail += `<tableParts count="1"><tablePart r:id="rId${links.length}"/></tableParts>`
    }
    if (links.length) files[`xl/worksheets/_rels/sheet${index + 1}.xml.rels`] = relationships(links)

    const freeze = sheet.freezeRows
    const view = `<sheetView showGridLines="0"${index ? '' : ' tabSelected="1"'} workbookViewId="0">${freeze ? `<pane ySplit="${freeze}" topLeftCell="A${freeze + 1}" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A${freeze + 1}" sqref="A${freeze + 1}"/>` : ''}</sheetView>`
    const rules = (sheet.rules ?? []).map((rule, priority) => `<conditionalFormatting sqref="${rule.range}"><cfRule type="cellIs" dxfId="${styles.rule(rule)}" priority="${priority + 1}" operator="equal"><formula>${escape(`"${rule.equals}"`)}</formula></cfRule></conditionalFormatting>`).join('')
    add(`xl/worksheets/sheet${index + 1}.xml`, 'spreadsheetml.worksheet+xml', `${HEAD}<worksheet xmlns="${MAIN}" xmlns:r="${REL}"><sheetPr><tabColor rgb="FF${sheet.tabColor}"/><pageSetUpPr fitToPage="1"/></sheetPr>`
      + `<sheetViews>${view}</sheetViews><sheetFormatPr defaultRowHeight="18" customHeight="1"/>`
      + `<cols>${sheet.widths.map((width, column) => `<col min="${column + 1}" max="${column + 1}" width="${width}" customWidth="1"/>`).join('')}</cols>`
      + `<sheetData>${data}</sheetData>`
      + (sheet.merges?.length ? `<mergeCells count="${sheet.merges.length}">${sheet.merges.map((range) => `<mergeCell ref="${range}"/>`).join('')}</mergeCells>` : '')
      + rules + '<printOptions horizontalCentered="1"/><pageMargins left="0.4" right="0.4" top="0.5" bottom="0.6" header="0.3" footer="0.3"/>'
      + `<pageSetup paperSize="9" orientation="${sheet.landscape ? 'landscape' : 'portrait'}" fitToWidth="1" fitToHeight="${sheet.onePage ? 1 : 0}"/>`
      + `<headerFooter><oddFooter>&amp;L&amp;8${escape(title.replace(/&/g, '&&'))}&amp;R&amp;8Halaman &amp;P dari &amp;N</oddFooter></headerFooter>${tail}</worksheet>`)
  })

  const titles = sheets.flatMap((sheet, index) => sheet.freezeRows ? [`<definedName name="_xlnm.Print_Titles" localSheetId="${index}">${escape(quote(sheet.name))}!$${sheet.freezeRows}:$${sheet.freezeRows}</definedName>`] : [])
  add('xl/workbook.xml', 'spreadsheetml.sheet.main+xml', `${HEAD}<workbook xmlns="${MAIN}" xmlns:r="${REL}"><bookViews><workbookView xWindow="0" yWindow="0" windowWidth="24000" windowHeight="12000"/></bookViews><sheets>${sheets.map((sheet, index) => `<sheet name="${escape(sheet.name)}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`).join('')}</sheets>${titles.length ? `<definedNames>${titles.join('')}</definedNames>` : ''}<calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`)
  files['xl/_rels/workbook.xml.rels'] = relationships([
    ...sheets.map((_, index): [string, string] => [`${REL}/worksheet`, `worksheets/sheet${index + 1}.xml`]),
    [`${REL}/styles`, 'styles.xml'], [`${REL}/sharedStrings`, 'sharedStrings.xml'],
  ])
  add('xl/styles.xml', 'spreadsheetml.styles+xml', styles.xml())
  add('xl/sharedStrings.xml', 'spreadsheetml.sharedStrings+xml', `${HEAD}<sst xmlns="${MAIN}" uniqueCount="${strings.items.length}">${strings.items.map((text) => `<si><t xml:space="preserve">${escape(text)}</t></si>`).join('')}</sst>`)
  files['_rels/.rels'] = relationships([[`${REL}/officeDocument`, 'xl/workbook.xml']])

  const contentTypes = `${HEAD}<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${types.map(([path, type]) => `<Override PartName="/${path}" ContentType="${type}"/>`).join('')}</Types>`
  const encoded = Object.entries({ '[Content_Types].xml': contentTypes, ...files }).map(([path, xml]) => [path, strToU8(xml)])
  // Disalin agar tipenya Uint8Array<ArrayBuffer> pada semua versi fflate; Blob mensyaratkannya.
  return new Uint8Array(zipSync(Object.fromEntries(encoded), { level: 6 }))
}
