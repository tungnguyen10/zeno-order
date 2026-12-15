import { describe, expect, it } from 'vitest'
import { customerNameSearch, escapeLike, formatOrderNumber, parseOrderQuery, shortOrderNumber } from '#shared/order-number'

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
  it('builds YYMMDD-NNNN from the Vietnam order date', () => {
    expect(formatOrderNumber('2026-12-14', 42)).toBe('261214-0042')
    expect(formatOrderNumber('2027-01-05', 1)).toBe('270105-0001')
    expect(formatOrderNumber('2026-12-14', 10000)).toBe('261214-10000')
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

  it('recognizes full order numbers with a dash, a space or nothing in between', () => {
    expect(parseOrderQuery('261214-0042')).toEqual({ kind: 'order_number', orderNumber: '261214-0042' })
    expect(parseOrderQuery('261214 0042')).toEqual({ kind: 'order_number', orderNumber: '261214-0042' })
    expect(parseOrderQuery('2612140042')).toEqual({ kind: 'order_number', orderNumber: '261214-0042' })
    expect(parseOrderQuery(' 261214-10000 ')).toEqual({ kind: 'order_number', orderNumber: '261214-10000' })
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
