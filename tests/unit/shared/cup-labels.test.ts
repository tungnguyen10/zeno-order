import { describe, expect, it } from 'vitest'
import { buildCupLabels, cupLabelToText, encodeCupLabelsEscPos, type CupLabelOrder } from '#shared/cup-labels'

// "2× Trà đào, 1× Bạc xỉu, 2× Trà vải": cups 1–2, 3, 4–5. Items arrive out of order on purpose.
const order = (over: Partial<CupLabelOrder & Record<string, unknown>> = {}): CupLabelOrder => ({
  orderNumber: 'Q7-261216-0042',
  dailyNumber: 42,
  fulfillmentType: 'PICKUP',
  tableName: null,
  createdAt: '2026-12-16T03:05:00Z', // VN 10:05
  items: [
    { id: 'c', position: 2, qty: 2, name: 'Trà vải', options: [], note: null },
    { id: 'a', position: 0, qty: 2, name: 'Trà đào', options: ['50% đường', 'Ít đá'], note: 'thêm đào' },
    { id: 'b', position: 1, qty: 1, name: 'Bạc xỉu', options: [], note: null },
  ],
  ...over,
})

const bytesOf = (text: string) => [...text].map(ch => ch.charCodeAt(0))
function countSequence(haystack: Uint8Array, needle: number[]): number {
  let count = 0
  for (let i = 0; i + needle.length <= haystack.length; i++) {
    if (needle.every((byte, j) => haystack[i + j] === byte)) count++
  }
  return count
}

describe('buildCupLabels', () => {
  it('makes one label per cup, numbered across the order by line position then quantity', () => {
    const labels = buildCupLabels(order())
    expect(labels.map(l => [l.cupCode, l.progress, l.name])).toEqual([
      ['0042-1', '1/5', 'Trà đào'],
      ['0042-2', '2/5', 'Trà đào'],
      ['0042-3', '3/5', 'Bạc xỉu'],
      ['0042-4', '4/5', 'Trà vải'],
      ['0042-5', '5/5', 'Trà vải'],
    ])
  })

  it('carries the call number, options, note, place, time and the full order number', () => {
    const [first] = buildCupLabels(order())
    expect(first).toEqual({
      callNumber: '0042',
      cupCode: '0042-1',
      cupNo: 1,
      cupsTotal: 5,
      progress: '1/5',
      name: 'Trà đào',
      options: ['50% đường', 'Ít đá'],
      note: 'thêm đào',
      placeLabel: 'Mang đi',
      timeLabel: '10:05',
      orderNumber: 'Q7-261216-0042',
      reprintLabel: null,
    })
  })

  it('prints the table for dine-in and "Giao hàng" for delivery', () => {
    expect(buildCupLabels(order({ fulfillmentType: 'DINE_IN', tableName: 'Bàn 5' }))[0]!.placeLabel).toBe('Bàn 5')
    expect(buildCupLabels(order({ fulfillmentType: 'DELIVERY' }))[0]!.placeLabel).toBe('Giao hàng')
  })

  it('never carries the customer name, phone or address, even when the order has them', () => {
    const withCustomer = { ...order(), customerName: 'Nguyễn Văn Lan', customerPhone: '0901234567', address: '12 Lê Lợi, Quận 1' }
    const labels = buildCupLabels(withCustomer)
    const everything = JSON.stringify(labels) + labels.map(l => cupLabelToText(l)).join('\n')
    for (const secret of ['Lan', '0901234567', 'Lê Lợi']) expect(everything).not.toContain(secret)
  })

  it('reprints only the chosen cups, keeping their original code and K/N, with an "In lại" line', () => {
    const labels = buildCupLabels(order(), { cupNos: [4, 2], reprintedAt: '2026-12-16T03:55:00Z' })
    expect(labels.map(l => [l.cupCode, l.progress, l.reprintLabel])).toEqual([
      ['0042-2', '2/5', 'In lại 10:55'],
      ['0042-4', '4/5', 'In lại 10:55'],
    ])
    expect(cupLabelToText(labels[0]!)).toContain('In lại 10:55')
    expect(buildCupLabels(order(), { cupNos: [] })).toEqual([])
  })
})

describe('cup label layout', () => {
  it('lays a label out as call number, cup code with K/N, dish, then place, time and order number', () => {
    expect(cupLabelToText(buildCupLabels(order())[0]!, 32).split('\n')).toEqual([
      '0042',
      '0042-1  1/5',
      '-'.repeat(32),
      'Trà đào',
      '  50% đường, Ít đá',
      '  * thêm đào',
      'Mang đi - 10:05',
      'Q7-261216-0042',
    ])
  })

  it.each([[32], [48]])('keeps every body line within %i columns', (width) => {
    const long = order({ items: [{ id: 'x', position: 0, qty: 1, name: 'Trà sữa trân châu đường đen kem cheese siêu to khổng lồ', options: ['Thêm trân châu trắng', 'Thêm thạch phô mai', 'Ít đá'], note: null }] })
    for (const line of cupLabelToText(buildCupLabels(long)[0]!, width).split('\n')) expect(line.length).toBeLessThanOrEqual(width)
  })

  it('cuts between labels only when the printer has a cutter, and tears on a dashed line otherwise', () => {
    const labels = buildCupLabels(order())
    const cut = [0x1d, 0x56, 0x01]
    const withCut = encodeCupLabelsEscPos(labels, 32, { cut: true })
    expect(countSequence(withCut, cut)).toBe(5)
    const noCut = encodeCupLabelsEscPos(labels, 32)
    expect(countSequence(noCut, cut)).toBe(0)
    expect(countSequence(noCut, bytesOf('- - - -'))).toBeGreaterThanOrEqual(4)
  })

  it('folds Vietnamese tones to ASCII for the thermal printer and prints every cup', () => {
    const bytes = encodeCupLabelsEscPos(buildCupLabels(order()), 48)
    expect([...bytes].every(byte => byte < 0x80)).toBe(true)
    const text = String.fromCharCode(...bytes)
    expect(text).toContain('Tra dao')
    expect(text).toContain('Bac xiu')
    for (const code of ['0042-1  1/5', '0042-5  5/5']) expect(text).toContain(code)
    expect(text.match(/Q7-261216-0042/g)).toHaveLength(5)
  })
})
