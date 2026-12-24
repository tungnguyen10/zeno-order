import { describe, expect, it } from 'vitest'
import { cartQuantityByProduct, chipColumns, plainLineOf, showsAsChips } from '../../../app/utils/menu-cart'

const line = (productId: string, quantity: number, over: { optionValueIds?: string[], note?: string } = {}) => ({
  productId, quantity, optionValueIds: over.optionValueIds ?? [], note: over.note ?? '',
})

describe('menu cart helpers', () => {
  it('sums every line of a product, whatever its options', () => {
    const totals = cartQuantityByProduct([line('tea', 1, { optionValueIds: ['L'] }), line('tea', 2), line('flan', 1)])
    expect(Object.fromEntries(totals)).toEqual({ tea: 3, flan: 1 })
  })

  it('the card stepper only takes from the plain line (no options, no note)', () => {
    const lines = [line('tea', 1, { note: 'ít đá' }), line('tea', 1, { optionValueIds: ['L'] }), line('tea', 2)]
    expect(plainLineOf(lines, 'tea')).toBe(lines[2])
    expect(plainLineOf([line('tea', 1, { note: 'ít đá' })], 'tea')).toBeUndefined()
  })

  it('short single-choice groups become chips; multi-choice and long names stay as rows', () => {
    const values = (...names: string[]) => names.map(name => ({ name }))
    expect(showsAsChips({ maxSelect: 1, values: values('M', 'L') })).toBe(true)
    expect(showsAsChips({ maxSelect: 1, values: values('100%', '70%', '50%', '30%', '0%') })).toBe(true)
    expect(showsAsChips({ maxSelect: 2, values: values('Trân châu', 'Thạch') })).toBe(false)
    expect(showsAsChips({ maxSelect: 1, values: values('Thêm một shot espresso đậm') })).toBe(false)
    expect(showsAsChips({ maxSelect: 1, values: values('1', '2', '3', '4', '5', '6', '7') })).toBe(false)
    expect(showsAsChips({ maxSelect: 1, values: [] })).toBe(false)
  })

  it('lays chips out in up to 4 columns', () => {
    expect([1, 2, 3, 4, 5, 6].map(chipColumns)).toEqual([1, 2, 3, 4, 3, 3])
  })
})
