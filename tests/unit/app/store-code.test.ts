import { describe, expect, it } from 'vitest'
import { orderNumberExample } from '../../../app/utils/store-code'

// 2026-12-16 17:30 UTC đã là 2026-12-17 theo giờ Việt Nam.
const now = new Date('2026-12-16T17:30:00Z')

describe('orderNumberExample', () => {
  it('uses the typed code once it is valid, normalized', () => {
    expect(orderNumberExample(' hn01 ', now)).toBe('HN01-261217-0042')
  })

  it('falls back to Q7 while the field is empty or invalid', () => {
    expect(orderNumberExample('', now)).toBe('Q7-261217-0042')
    expect(orderNumberExample(undefined, now)).toBe('Q7-261217-0042')
    expect(orderNumberExample('Q-7', now)).toBe('Q7-261217-0042')
  })
})
