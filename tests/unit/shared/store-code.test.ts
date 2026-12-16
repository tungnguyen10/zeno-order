import { describe, expect, it } from 'vitest'
import { isStoreCode, normalizeStoreCode, STORE_CODE_FORMAT_MESSAGE, STORE_CODE_REQUIRED_MESSAGE, storeCodeSchema, storeLabel } from '#shared/store-code'

describe('normalizeStoreCode', () => {
  it('upper-cases, drops spaces and Vietnamese diacritics', () => {
    expect(normalizeStoreCode(' q7 ')).toBe('Q7')
    expect(normalizeStoreCode('hn 01')).toBe('HN01')
    expect(normalizeStoreCode('Hà Đông')).toBe('HADONG')
    expect(normalizeStoreCode('Hà Đông'.normalize('NFD'))).toBe('HADONG')
  })

  it('leaves other characters for the format check to reject', () => {
    expect(normalizeStoreCode('q-7')).toBe('Q-7')
  })
})

describe('isStoreCode', () => {
  it.each(['Q7', 'HN01', 'CN01', 'AB', 'ABCDEF'])('accepts %j', (code) => {
    expect(isStoreCode(code)).toBe(true)
  })

  it.each(['', 'Q', '7Q', 'ABCDEFG', 'Q-7', 'q7', 'Q 7'])('rejects %j', (code) => {
    expect(isStoreCode(code)).toBe(false)
  })
})

describe('storeCodeSchema', () => {
  it('normalizes before checking the format', () => {
    expect(storeCodeSchema.parse(' q7 ')).toBe('Q7')
    expect(storeCodeSchema.parse('Hà Đông')).toBe('HADONG')
  })

  it.each(['', '  '])('rejects empty input %j as required', (raw) => {
    expect(storeCodeSchema.safeParse(raw).error?.issues[0]?.message).toBe(STORE_CODE_REQUIRED_MESSAGE)
  })

  it.each(['7Q', 'Q-7', 'Quận 7 mới'])('rejects %j with a Vietnamese format message', (raw) => {
    const result = storeCodeSchema.safeParse(raw)
    expect(result.success).toBe(false)
    expect(result.error?.issues[0]?.message).toBe(STORE_CODE_FORMAT_MESSAGE)
  })
})

describe('storeLabel', () => {
  it('puts the code before the name, or shows only the name', () => {
    expect(storeLabel({ name: 'Quán Quận 7', code: 'Q7' })).toBe('Q7 · Quán Quận 7')
    expect(storeLabel({ name: 'Quán Mới', code: null })).toBe('Quán Mới')
  })
})

describe('storeCodeSchema messages', () => {
  it('reports a single issue: empty or malformed', () => {
    expect(storeCodeSchema.safeParse('  ').error?.issues.map(i => i.message)).toEqual([STORE_CODE_REQUIRED_MESSAGE])
    expect(storeCodeSchema.safeParse('Q-7').error?.issues.map(i => i.message)).toEqual([STORE_CODE_FORMAT_MESSAGE])
  })
})
