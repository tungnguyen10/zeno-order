import { describe, expect, it } from 'vitest'
import { attachCups } from '../../../server/services/ordering/cups'

const items = [
  { id: 'dao', qty: 2, position: 0 },
  { id: 'bac-xiu', qty: 1, position: 1 },
]

describe('attachCups', () => {
  it('marks only the ticked cups while the kitchen is still working', () => {
    expect(attachCups('PREPARING', items, new Set([2]))).toEqual({
      items: [
        { id: 'dao', qty: 2, position: 0, cups: [{ cupNo: 1, done: false }, { cupNo: 2, done: true }] },
        { id: 'bac-xiu', qty: 1, position: 1, cups: [{ cupNo: 3, done: false }] },
      ],
      cupsDone: 1,
      cupsTotal: 3,
    })
  })

  it.each(['READY', 'DELIVERING', 'COMPLETED'] as const)('counts every cup done once %s, without progress rows', (status) => {
    const result = attachCups(status, items, new Set())
    expect(result).toMatchObject({ cupsDone: 3, cupsTotal: 3 })
    expect(result.items.flatMap(item => item.cups).every(cup => cup.done)).toBe(true)
  })

  it('keeps the input line order and numbers cups by position', () => {
    const result = attachCups('NEW', [items[1]!, items[0]!], new Set())
    expect(result.items.map(item => [item.id, item.cups.map(cup => cup.cupNo)])).toEqual([['bac-xiu', [3]], ['dao', [1, 2]]])
  })
})
