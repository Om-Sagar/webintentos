import type { Report } from '../../shared/types'
import { formatDate } from './compute'

/**
 * A dependency-free PDF writer for generated reports. It draws the report on
 * positioned text and vector primitives only (no fonts are embedded), so the
 * same code produces the file on Node and inside a Worker.
 */

const PAGE_WIDTH = 595.28
const PAGE_HEIGHT = 841.89
const MARGIN = 44
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN * 2
const BOTTOM = 72

const INK = '0.11 0.10 0.09'
const MUTED = '0.46 0.43 0.39'
const FAINT = '0.62 0.59 0.55'
const ACCENT = '0.93 0.63 0.35'
const ACCENT_DEEP = '0.60 0.36 0.16'
const SURFACE = '0.97 0.96 0.94'
const LINE = '0.87 0.85 0.82'
const WHITE = '1 1 1'

const BODY = 'F1'
const BOLD = 'F2'

function normalize(value: string): string {
  return value
    .replaceAll('₹', 'Rs ')
    .replaceAll('–', '-')
    .replaceAll('—', '-')
    .replaceAll('·', '-')
    .replaceAll('’', "'")
    .replaceAll('“', '"')
    .replaceAll('”', '"')
    .replace(/[^\x20-\x7e]/g, '?')
}

function escapePdf(value: string): string {
  return normalize(value).replaceAll('\\', '\\\\').replaceAll('(', '\\(').replaceAll(')', '\\)')
}

function num(value: number): string {
  return (Math.round(value * 100) / 100).toString()
}

function measure(text: string, size: number, font: string = BODY): number {
  return normalize(text).length * size * (font === BOLD ? 0.55 : 0.5)
}

function truncate(text: string, width: number, size: number, font: string = BODY): string {
  const value = normalize(text)
  if (measure(value, size, font) <= width) return value
  let out = value
  while (out.length > 1 && measure(`${out}..`, size, font) > width) out = out.slice(0, -1)
  return `${out}..`
}

function wrap(text: string, width: number, size: number, font: string): string[] {
  const words = normalize(text).split(' ')
  const lines: string[] = []
  let current = ''
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word
    if (measure(candidate, size, font) <= width || !current) {
      current = candidate
    } else {
      lines.push(current)
      current = word
    }
  }
  if (current) lines.push(current)
  return lines.length ? lines : ['']
}

const rectOp = (x: number, y: number, w: number, h: number, color: string) =>
  `${color} rg\n${num(x)} ${num(y)} ${num(w)} ${num(h)} re f`

const lineOp = (x1: number, y1: number, x2: number, y2: number, color: string, width = 0.7) =>
  `${color} RG\n${num(width)} w\n${num(x1)} ${num(y1)} m\n${num(x2)} ${num(y2)} l S`

function textOp(
  x: number,
  y: number,
  size: number,
  color: string,
  value: string,
  font: string = BODY,
  tracking = 0,
): string {
  const spacing = tracking ? ` ${num(tracking)} Tc` : ''
  return `${color} rg\nBT\n/${font} ${num(size)} Tf${spacing}\n1 0 0 1 ${num(x)} ${num(y)} Tm\n(${escapePdf(value)}) Tj\nET`
}

interface ChartPoint {
  label: string
  value: number
}

export function reportToPdf(report: Report): Uint8Array {
  const pages: string[][] = []
  let ops: string[] = []
  let y = 0

  const push = (...commands: string[]) => {
    ops.push(...commands.filter(Boolean))
  }

  const drawCover = () => {
    push(
      rectOp(0, PAGE_HEIGHT - 132, PAGE_WIDTH, 132, INK),
      rectOp(0, PAGE_HEIGHT - 138, PAGE_WIDTH, 6, ACCENT),
      textOp(MARGIN, PAGE_HEIGHT - 42, 7.5, ACCENT, 'WEBINTENTOS', BOLD, 1.8),
      textOp(MARGIN, PAGE_HEIGHT - 58, 7, '0.70 0.67 0.63', 'REPORT', BOLD, 1.4),
    )
    const titleLines = wrap(report.title, CONTENT_WIDTH - 20, 19, BOLD).slice(0, 2)
    titleLines.forEach((line, index) => {
      push(textOp(MARGIN, PAGE_HEIGHT - 88 - index * 24, 19, WHITE, line, BOLD))
    })

    const badge = report.type.toUpperCase()
    const badgeWidth = measure(badge, 7, BOLD) + 22
    push(
      rectOp(PAGE_WIDTH - MARGIN - badgeWidth, PAGE_HEIGHT - 46, badgeWidth, 18, '0.24 0.22 0.20'),
      textOp(PAGE_WIDTH - MARGIN - badgeWidth + 11, PAGE_HEIGHT - 40, 7, ACCENT, badge, BOLD, 1.1),
    )

    y = PAGE_HEIGHT - 168
    push(
      textOp(MARGIN, y + 14, 6.2, MUTED, 'REPORTING RANGE', BOLD, 1.2),
      textOp(MARGIN, y, 10.5, INK, `${formatDate(report.range.start)}  -  ${formatDate(report.range.end)}`),
      textOp(MARGIN + CONTENT_WIDTH / 2, y + 14, 6.2, MUTED, 'GENERATED', BOLD, 1.2),
      textOp(MARGIN + CONTENT_WIDTH / 2, y, 10.5, INK, formatDate(report.createdAt)),
      lineOp(MARGIN, y - 16, PAGE_WIDTH - MARGIN, y - 16, LINE),
    )
    y -= 42
  }

  const drawContinuation = () => {
    push(
      rectOp(0, PAGE_HEIGHT - 54, PAGE_WIDTH, 54, INK),
      rectOp(0, PAGE_HEIGHT - 58, PAGE_WIDTH, 4, ACCENT),
      textOp(MARGIN, PAGE_HEIGHT - 33, 8.5, WHITE, truncate(report.title, CONTENT_WIDTH - 130, 8.5, BOLD), BOLD),
      textOp(PAGE_WIDTH - MARGIN - 62, PAGE_HEIGHT - 33, 6.5, FAINT, 'WEBINTENTOS', BOLD, 1.2),
    )
    y = PAGE_HEIGHT - 88
  }

  const newPage = () => {
    if (ops.length) pages.push(ops)
    ops = []
    if (pages.length === 0) drawCover()
    else drawContinuation()
  }

  const ensure = (needed: number) => {
    if (y - needed < BOTTOM) newPage()
  }

  const section = (title: string) => {
    ensure(60)
    push(
      textOp(MARGIN, y, 7.2, ACCENT_DEEP, title.toUpperCase(), BOLD, 1.6),
      lineOp(MARGIN, y - 8, PAGE_WIDTH - MARGIN, y - 8, ACCENT, 1),
    )
    y -= 26
  }

  const summaryCards = (rows: { label: string; value: string }[]) => {
    const columns = 3
    const gap = 10
    const cardWidth = (CONTENT_WIDTH - gap * (columns - 1)) / columns
    const cardHeight = 44
    rows.forEach((row, index) => {
      const column = index % columns
      if (column === 0) ensure(cardHeight + 10)
      const x = MARGIN + column * (cardWidth + gap)
      const top = y
      push(
        rectOp(x, top - cardHeight, cardWidth, cardHeight, SURFACE),
        rectOp(x, top - cardHeight, 3, cardHeight, ACCENT),
        textOp(x + 12, top - 15, 6, MUTED, truncate(row.label, cardWidth - 22, 6, BOLD).toUpperCase(), BOLD, 0.6),
        textOp(x + 12, top - 32, 10, INK, truncate(row.value, cardWidth - 22, 10, BOLD), BOLD),
      )
      if (column === columns - 1 || index === rows.length - 1) y -= cardHeight + 10
    })
    y -= 6
  }

  const chartBars = (points: ChartPoint[]) => {
    const items = points.slice(0, 16)
    if (!items.length) return
    const areaHeight = 96
    ensure(areaHeight + 46)
    const baseline = y - areaHeight
    const max = Math.max(...items.map((item) => item.value), 1)
    const slot = CONTENT_WIDTH / items.length
    const barWidth = Math.min(28, slot * 0.6)

    for (let step = 0; step <= 3; step += 1) {
      const gridY = baseline + (areaHeight / 3) * step
      push(lineOp(MARGIN, gridY, PAGE_WIDTH - MARGIN, gridY, '0.93 0.92 0.90', 0.5))
    }

    items.forEach((item, index) => {
      const height = Math.max(2, (Math.max(item.value, 0) / max) * (areaHeight - 6))
      const x = MARGIN + slot * index + (slot - barWidth) / 2
      push(
        rectOp(x, baseline, barWidth, height, ACCENT),
        rectOp(x, baseline, barWidth, Math.min(height, 3), ACCENT_DEEP),
        textOp(x + Math.max(0, (barWidth - measure(truncate(item.label, slot - 4, 5.6), 5.6)) / 2), baseline - 12, 5.6, MUTED, truncate(item.label, slot - 4, 5.6)),
      )
    })

    y = baseline - 26
  }

  const dataTable = (columns: string[], rows: (string | number)[][]) => {
    if (!rows.length || !columns.length) return
    const weights = columns.map((column, index) => {
      const longest = rows.reduce(
        (max, row) => Math.max(max, String(row[index] ?? '').length),
        column.length,
      )
      return Math.min(Math.max(longest, 8), 48)
    })
    const total = weights.reduce((sum, weight) => sum + weight, 0)
    const widths = weights.map((weight) => (weight / total) * CONTENT_WIDTH)
    const headerHeight = 20
    const rowHeight = 17

    const drawHeader = () => {
      ensure(headerHeight + rowHeight * 2)
      push(rectOp(MARGIN, y - headerHeight, CONTENT_WIDTH, headerHeight, INK))
      let x = MARGIN
      columns.forEach((column, index) => {
        push(
          textOp(
            x + 6,
            y - 13,
            6.4,
            WHITE,
            truncate(column, widths[index] - 12, 6.4, BOLD).toUpperCase(),
            BOLD,
            0.5,
          ),
        )
        x += widths[index]
      })
      y -= headerHeight
    }

    drawHeader()
    rows.forEach((row, rowIndex) => {
      if (y - rowHeight < BOTTOM) {
        newPage()
        drawHeader()
      }
      if (rowIndex % 2 === 1) push(rectOp(MARGIN, y - rowHeight, CONTENT_WIDTH, rowHeight, SURFACE))
      let x = MARGIN
      row.forEach((cell, index) => {
        push(textOp(x + 6, y - 11.5, 7.2, INK, truncate(String(cell), widths[index] - 12, 7.2)))
        x += widths[index]
      })
      push(lineOp(MARGIN, y - rowHeight, PAGE_WIDTH - MARGIN, y - rowHeight, LINE, 0.4))
      y -= rowHeight
    })
    y -= 16
  }

  /* ------------------------------- Compose body ------------------------------ */

  newPage()

  if (report.summary.length) {
    section('Summary')
    summaryCards(report.summary)
  }

  if (report.chart.length) {
    section(report.type === 'payments' ? 'Activity' : 'Revenue trend')
    chartBars(report.chart)
  }

  if (report.table.rows.length) {
    section('Detail')
    dataTable(report.table.columns, report.table.rows)
  } else {
    section('Detail')
    push(textOp(MARGIN, y - 12, 8.5, MUTED, 'No rows were produced for this range with the current records.'))
    y -= 30
  }

  ensure(40)
  push(
    lineOp(MARGIN, y - 4, PAGE_WIDTH - MARGIN, y - 4, LINE),
    textOp(MARGIN, y - 20, 6.5, FAINT, `REPORT ID  ${report.id}`, BOLD, 0.9),
    textOp(MARGIN, y - 32, 6.5, FAINT, `SOURCE  ${report.type.toUpperCase()} REPORT  -  figures aggregated from stored records`),
  )

  pages.push(ops)

  /* -------------------------------- Serialize -------------------------------- */

  const footer = (pageNumber: number) => {
    const label = truncate(report.title, CONTENT_WIDTH - 110, 6.5)
    return [
      lineOp(MARGIN, 52, PAGE_WIDTH - MARGIN, 52, LINE, 0.5),
      textOp(MARGIN, 38, 6.5, FAINT, `WebIntentOS  -  ${label}`),
      textOp(PAGE_WIDTH - MARGIN - 68, 38, 6.5, FAINT, `PAGE ${pageNumber} OF ${pages.length}`, BOLD, 0.8),
    ].join('\n')
  }

  const pageContents = pages.map((pageOps, index) => `${pageOps.join('\n')}\n${footer(index + 1)}`)
  const pageCount = pageContents.length
  const fontRegularId = 3 + pageCount * 2
  const fontBoldId = fontRegularId + 1

  const objects: string[] = []
  objects[1] = '<< /Type /Catalog /Pages 2 0 R >>'
  objects[2] =
    `<< /Type /Pages /Kids [${pageContents.map((_, index) => `${3 + index} 0 R`).join(' ')}] /Count ${pageCount} >>`

  pageContents.forEach((content, index) => {
    const pageId = 3 + index
    const contentId = 3 + pageCount + index
    objects[pageId] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(PAGE_WIDTH)} ${num(PAGE_HEIGHT)}] ` +
      `/Resources << /Font << /F1 ${fontRegularId} 0 R /F2 ${fontBoldId} 0 R >> >> /Contents ${contentId} 0 R >>`
    objects[contentId] = `<< /Length ${content.length} >>\nstream\n${content}\nendstream`
  })

  objects[fontRegularId] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'
  objects[fontBoldId] =
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'

  let pdf = '%PDF-1.4\n'
  const offsets: number[] = []
  for (let id = 1; id < objects.length; id += 1) {
    offsets[id] = pdf.length
    pdf += `${id} 0 obj\n${objects[id]}\nendobj\n`
  }
  const xrefOffset = pdf.length
  const size = objects.length
  pdf += `xref\n0 ${size}\n0000000000 65535 f \n`
  for (let id = 1; id < size; id += 1) {
    pdf += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`
  }
  pdf += `trailer\n<< /Size ${size} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`

  const bytes = new Uint8Array(pdf.length)
  for (let index = 0; index < pdf.length; index += 1) bytes[index] = pdf.charCodeAt(index) & 0xff
  return bytes
}
