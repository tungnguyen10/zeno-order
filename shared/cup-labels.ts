import { stripVietnameseTones, ticketPlaceLabel, vnTimeLabel, wrap, type TicketFulfillment } from './kitchen-ticket'
import { cupCode, expandCups, shortOrderNumber } from './order-number'

/**
 * Tem dán ly (Giai đoạn 2, F7): mỗi ly một tem, in trên máy in giấy cuộn đang có (Quyết định 19).
 * Tem đi theo ly ra khỏi quán nên **không** có tên, SĐT hay địa chỉ khách (Quyết định 8, 18): chỉ số gọi, mã ly,
 * thứ tự ly trên cả đơn, món, nơi nhận, giờ đặt và số đơn đầy đủ để tra cứu khi khách hỏi lại.
 */
export interface CupLabelOrder {
  orderNumber: string
  dailyNumber: number
  fulfillmentType: TicketFulfillment
  tableName?: string | null
  createdAt: string
  items: { id: string, position: number, qty: number, name: string, options: string[], note?: string | null }[]
}

export interface CupLabel {
  /** Số gọi lớn `0042`. */
  callNumber: string
  /** Mã ly `0042-3`. */
  cupCode: string
  cupNo: number
  cupsTotal: number
  /** `3/5`: ly thứ mấy trên cả đơn. */
  progress: string
  name: string
  options: string[]
  note: string | null
  /** `Mang đi` / `Bàn 5` / `Giao hàng`. */
  placeLabel: string
  /** Giờ đặt `HH:mm` (giờ Việt Nam). */
  timeLabel: string
  /** Số đơn đầy đủ `Q7-261216-0042`. */
  orderNumber: string
  /** `In lại 10:55` trên tem in lại, để phân biệt với tem cũ còn sót; null ở tem gốc. */
  reprintLabel: string | null
}

export interface CupLabelOptions {
  /** Chỉ in các ly này (in lại tem rách); thiếu thì in mọi ly. Mã ly và `K/N` giữ như tem gốc. */
  cupNos?: readonly number[]
  /** Lúc in lại (ISO): thêm dòng "In lại HH:mm". */
  reprintedAt?: string
}

export function buildCupLabels(order: CupLabelOrder, opts: CupLabelOptions = {}): CupLabel[] {
  const cups = expandCups(order.items)
  const items = new Map(order.items.map(item => [item.id, item]))
  const wanted = opts.cupNos ? new Set(opts.cupNos) : null
  const placeLabel = ticketPlaceLabel(order)
  const timeLabel = vnTimeLabel(order.createdAt)
  const reprintLabel = opts.reprintedAt ? `In lại ${vnTimeLabel(opts.reprintedAt)}` : null
  return cups
    .filter(cup => !wanted || wanted.has(cup.cupNo))
    .map((cup) => {
      const item = items.get(cup.itemId)!
      return {
        callNumber: shortOrderNumber(order.dailyNumber),
        cupCode: cupCode(order.dailyNumber, cup.cupNo),
        cupNo: cup.cupNo,
        cupsTotal: cups.length,
        progress: `${cup.cupNo}/${cups.length}`,
        name: item.name,
        options: item.options,
        note: item.note ?? null,
        placeLabel,
        timeLabel,
        orderNumber: order.orderNumber,
        reprintLabel,
      }
    })
}

/** Phần thân tem (dưới số gọi) dạng chữ thường, theo khổ `width` ký tự (32 cho 58 mm, 48 cho 80 mm). */
export function cupLabelBodyLines(label: CupLabel, width = 32): string[] {
  const lines: string[] = ['-'.repeat(width)]
  // `wrap` bỏ khoảng trắng đầu dòng, nên thụt lề sau khi ngắt (mọi dòng con của tùy chọn/ghi chú đều thụt).
  const indented = (text: string) => wrap(text, width - 2).forEach(line => lines.push(`  ${line}`))
  wrap(label.name, width).forEach(line => lines.push(line))
  if (label.options.length) indented(label.options.join(', '))
  if (label.note) indented(`* ${label.note}`)
  lines.push([label.placeLabel, label.timeLabel].filter(Boolean).join(' - '))
  if (label.reprintLabel) lines.push(label.reprintLabel)
  lines.push(label.orderNumber)
  return lines
}

/** Cả tem dạng chữ (dùng cho test và để nhìn bố cục ESC/POS). */
export function cupLabelToText(label: CupLabel, width = 32): string {
  return [label.callNumber, `${label.cupCode}  ${label.progress}`, ...cupLabelBodyLines(label, width)].join('\n')
}

const ESC = 0x1b
const GS = 0x1d
const LF = 0x0a

/**
 * Mọi tem của một lần in thành một chuỗi lệnh ESC/POS (bỏ dấu tiếng Việt như phiếu bếp).
 * `cut`: cắt giấy (`GS V`) giữa các tem, chỉ khi máy có dao cắt; tắt thì in đường gạch và đẩy giấy để xé tay.
 */
export function encodeCupLabelsEscPos(labels: readonly CupLabel[], width = 32, opts: { cut?: boolean } = {}): Uint8Array {
  const bytes: number[] = []
  const ascii = (text: string) => {
    for (const ch of stripVietnameseTones(text)) bytes.push(ch.charCodeAt(0) & 0x7f)
  }
  const line = (text: string) => { ascii(text); bytes.push(LF) }
  const cut = () => bytes.push(GS, 0x56, 0x01)

  bytes.push(ESC, 0x40) // initialize
  labels.forEach((label, index) => {
    bytes.push(ESC, 0x61, 0x01) // center
    bytes.push(GS, 0x21, 0x11) // double width + height
    line(label.callNumber)
    bytes.push(GS, 0x21, 0x00, ESC, 0x45, 0x01) // normal size, bold
    line(`${label.cupCode}  ${label.progress}`)
    bytes.push(ESC, 0x45, 0x00, ESC, 0x61, 0x00) // bold off, left
    for (const body of cupLabelBodyLines(label, width)) line(body)

    const last = index === labels.length - 1
    if (opts.cut) {
      bytes.push(LF, LF, LF)
      cut()
    }
    else if (!last) {
      // Đường xé tay giữa hai tem.
      bytes.push(LF)
      line('- '.repeat(Math.floor(width / 2)).trimEnd())
      bytes.push(LF)
    }
    else {
      bytes.push(LF, LF, LF)
    }
  })
  return Uint8Array.from(bytes)
}
