import { describe, expect, it } from 'vitest'
import { filterByQuery, normalizeSearch } from '#shared/text-search'

describe('normalizeSearch', () => {
  it('lowercases, strips diacritics, maps đ and collapses spaces', () => {
    expect(normalizeSearch('  Phường  Bến Thành ')).toBe('phuong ben thanh')
    expect(normalizeSearch('Đặc khu Côn Đảo')).toBe('dac khu con dao')
  })
  it('treats composed and decomposed input the same', () => {
    expect(normalizeSearch('Bến'.normalize('NFD'))).toBe(normalizeSearch('Bến'.normalize('NFC')))
  })
})

describe('filterByQuery', () => {
  const items = [{ name: 'Phường Bến Thành' }, { name: 'Phường Sài Gòn' }, { name: 'Xã Củ Chi' }]
  const labelOf = (item: { name: string }) => item.name

  it('matches without diacritics, in any case, with extra spaces', () => {
    expect(filterByQuery(items, 'BEN  thanh', labelOf)).toEqual([items[0]])
    expect(filterByQuery(items, 'cu chi', labelOf)).toEqual([items[2]])
  })
  it('requires every token to match', () => {
    expect(filterByQuery(items, 'phuong sai', labelOf)).toEqual([items[1]])
    expect(filterByQuery(items, 'phuong chi', labelOf)).toEqual([])
  })
  it('returns everything for an empty or blank query', () => {
    expect(filterByQuery(items, '', labelOf)).toEqual(items)
    expect(filterByQuery(items, '   ', labelOf)).toEqual(items)
  })
})
