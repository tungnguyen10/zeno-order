import { describe, expect, it } from 'vitest'
import { cupCode, customerNameSearch, escapeLike, expandCups, formatOrderNumber, fullCupCode, parseOrderQuery, shortOrderNumber } from '#shared/order-number'

describe('shortOrderNumber', () => {
  it('pads to 4 digits and grows past 9999 instead of truncating', () => {
    expect(shortOrderNumber(1)).toBe('0001')
    expect(shortOrderNumber(42)).toBe('0042')
    expect(shortOrderNumber(9999)).toBe('9999')
    expect(shortOrderNumber(10000)).toBe('10000')
    expect(shortOrderNumber(123456)).toBe('123456')
  })
})

describe('formatOrderNumber', () => {
  it('builds YYMMDD-NNNN from the Vietnam order date when the store has no code', () => {
    expect(formatOrderNumber(null, '2026-12-14', 42)).toBe('261214-0042')
    expect(formatOrderNumber(null, '2027-01-05', 1)).toBe('270105-0001')
    expect(formatOrderNumber(null, '2026-12-14', 10000)).toBe('261214-10000')
  })

  it('puts the store code in front when the store has one', () => {
    expect(formatOrderNumber('Q7', '2026-12-16', 42)).toBe('Q7-261216-0042')
    expect(formatOrderNumber('ABCDEF', '2026-12-16', 10000)).toBe('ABCDEF-261216-10000')
  })
})

describe('customerNameSearch', () => {
  it('folds case, Vietnamese diacritics and spacing', () => {
    expect(customerNameSearch('  Nguyễn  Văn   Hùng ')).toBe('nguyen van hung')
    expect(customerNameSearch('ĐẶNG Thị Ánh')).toBe('dang thi anh')
    expect(customerNameSearch('Trương\tQuỳnh')).toBe('truong quynh')
  })

  it('gives the same value for decomposed (NFD) and composed (NFC) input', () => {
    expect(customerNameSearch('Hùng Đức'.normalize('NFD'))).toBe(customerNameSearch('Hùng Đức'.normalize('NFC')))
  })

  it('is null for missing or blank names', () => {
    expect(customerNameSearch(null)).toBeNull()
    expect(customerNameSearch(undefined)).toBeNull()
    expect(customerNameSearch('')).toBeNull()
    expect(customerNameSearch('   ')).toBeNull()
  })
})

describe('escapeLike', () => {
  it('escapes LIKE wildcards and the escape character itself', () => {
    expect(escapeLike('50%_off\\')).toBe('50\\%\\_off\\\\')
    expect(escapeLike('hung')).toBe('hung')
  })
})

describe('parseOrderQuery', () => {
  it('treats blank input as empty', () => {
    expect(parseOrderQuery('')).toEqual({ kind: 'empty' })
    expect(parseOrderQuery('   ')).toEqual({ kind: 'empty' })
  })

  const uncoded = (orderDate: string, dailyNumber: number) => ({ kind: 'order_number', storeCode: null, orderDate, dailyNumber })
  const coded = (storeCode: string, orderDate: string, dailyNumber: number) => ({ kind: 'order_number', storeCode, orderDate, dailyNumber })

  it('recognizes full order numbers with a dash, a space or nothing in between', () => {
    expect(parseOrderQuery('261214-0042')).toEqual(uncoded('2026-12-14', 42))
    expect(parseOrderQuery('261214 0042')).toEqual(uncoded('2026-12-14', 42))
    expect(parseOrderQuery('2612140042')).toEqual(uncoded('2026-12-14', 42))
    expect(parseOrderQuery(' 261214-10000 ')).toEqual(uncoded('2026-12-14', 10000))
  })

  it('recognizes order numbers with a store code in any case and with spaces', () => {
    expect(parseOrderQuery('Q7-261216-0042')).toEqual(coded('Q7', '2026-12-16', 42))
    expect(parseOrderQuery('q7 261216 0042')).toEqual(coded('Q7', '2026-12-16', 42))
    expect(parseOrderQuery('hn01-2612160042')).toEqual(coded('HN01', '2026-12-16', 42))
    expect(parseOrderQuery(' ABCDEF - 261216-10000 ')).toEqual(coded('ABCDEF', '2026-12-16', 10000))
  })

  it('needs a separator between the store code and the date', () => {
    expect(parseOrderQuery('Q7261216-0042').kind).not.toBe('order_number')
  })

  it('treats impossible dates as nothing to search', () => {
    expect(parseOrderQuery('261340-0042')).toEqual({ kind: 'empty' })
    expect(parseOrderQuery('260230-0042')).toEqual({ kind: 'empty' })
    expect(parseOrderQuery('Q7-261232-0042')).toEqual({ kind: 'empty' })
    expect(parseOrderQuery('280229-0001')).toEqual(uncoded('2028-02-29', 1))
  })

  it('treats exactly 4 digits as ambiguous between a call number and a phone suffix', () => {
    expect(parseOrderQuery('0042')).toEqual({ kind: 'digits4', digits: '0042' })
    expect(parseOrderQuery('5678')).toEqual({ kind: 'digits4', digits: '5678' })
  })

  it('normalizes a full phone number before trying the order-number pattern', () => {
    expect(parseOrderQuery('0912345678')).toEqual({ kind: 'phone', phone: '0912345678' })
    expect(parseOrderQuery('+84 912 345 678')).toEqual({ kind: 'phone', phone: '0912345678' })
    expect(parseOrderQuery('0912.345.678')).toEqual({ kind: 'phone', phone: '0912345678' })
  })

  it('treats 5 to 9 digits as a phone suffix', () => {
    expect(parseOrderQuery('45678')).toEqual({ kind: 'phone_suffix', digits: '45678' })
    expect(parseOrderQuery('345 678')).toEqual({ kind: 'phone_suffix', digits: '345678' })
    expect(parseOrderQuery('912345678')).toEqual({ kind: 'phone_suffix', digits: '912345678' })
  })

  it('ignores digit strings that can be neither an order number nor a phone', () => {
    expect(parseOrderQuery('7')).toEqual({ kind: 'empty' })
    expect(parseOrderQuery('123')).toEqual({ kind: 'empty' })
    expect(parseOrderQuery('12345678901234')).toEqual({ kind: 'empty' })
  })

  it('splits a name into folded tokens', () => {
    expect(parseOrderQuery('Hùng')).toEqual({ kind: 'name', tokens: ['hung'] })
    expect(parseOrderQuery('  Văn   HÙNG ')).toEqual({ kind: 'name', tokens: ['van', 'hung'] })
  })

  it('requires at least 2 characters for a name search', () => {
    expect(parseOrderQuery('a')).toEqual({ kind: 'empty' })
    expect(parseOrderQuery('An')).toEqual({ kind: 'name', tokens: ['an'] })
  })
})

describe('cup codes (F2)', () => {
  const line = (id: string, qty: number, position: number) => ({ id, qty, position })

  it('numbers cups across the order by line position, then quantity', () => {
    // "2× Trà đào, 1× Bạc xỉu, 2× Trà vải", given out of order on purpose.
    const cups = expandCups([line('vai', 2, 2), line('dao', 2, 0), line('bac-xiu', 1, 1)])
    expect(cups).toEqual([
      { cupNo: 1, itemId: 'dao', lineNo: 1 },
      { cupNo: 2, itemId: 'dao', lineNo: 1 },
      { cupNo: 3, itemId: 'bac-xiu', lineNo: 2 },
      { cupNo: 4, itemId: 'vai', lineNo: 3 },
      { cupNo: 5, itemId: 'vai', lineNo: 3 },
    ])
  })

  it('breaks position ties by id, like listItems, and handles an empty order', () => {
    expect(expandCups([line('b', 1, 0), line('a', 1, 0)]).map(c => c.itemId)).toEqual(['a', 'b'])
    expect(expandCups([])).toEqual([])
  })

  it('formats the cup code with the call number and the full code with the order number', () => {
    expect(cupCode(42, 3)).toBe('0042-3')
    expect(cupCode(10_000, 12)).toBe('10000-12')
    expect(fullCupCode('Q7-261216-0042', 3)).toBe('Q7-261216-0042-3')
    expect(fullCupCode('261216-0042', 1)).toBe('261216-0042-1')
  })
})
