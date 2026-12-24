import { describe, expect, it } from 'vitest'
import { onboardingInputSchema, slugify, slugSchema, storePauseInputSchema, updateStoreInputSchema } from '#shared/schemas/identity'
import { STORE_CODE_FORMAT_MESSAGE } from '#shared/store-code'

describe('slugify', () => {
  it.each([
    ['Trà Sữa Đậu Đỏ', 'tra-sua-dau-do'],
    ['  Hello   World!! ', 'hello-world'],
    ['Cà phê Muối 24/7', 'ca-phe-muoi-24-7'],
    ['---', ''],
  ])('%s → %s', (input, expected) => {
    expect(slugify(input)).toBe(expected)
  })

  it('caps length at 40 without a trailing dash', () => {
    const slug = slugify('a'.repeat(39) + ' bcd')
    expect(slug.length).toBeLessThanOrEqual(40)
    expect(slug.endsWith('-')).toBe(false)
  })
})

describe('slugSchema', () => {
  it('normalizes case and whitespace', () => {
    expect(slugSchema.parse('  Tra-Sua-A1 ')).toBe('tra-sua-a1')
  })

  it.each(['ab', 'app', 'api', 's', 'o', 'login', 'bad slug', 'a--b', '-ab', 'ab-', 'trà-sữa', 'x'.repeat(41)])(
    'rejects %s',
    (value) => {
      expect(slugSchema.safeParse(value).success).toBe(false)
    },
  )
})

describe('onboardingInputSchema', () => {
  it('trims names, validates slug and normalizes the store code', () => {
    expect(onboardingInputSchema.parse({ orgName: '  Zeno  ', storeName: ' Quán A ', storeSlug: 'quan-a', storeCode: ' q7 ' }))
      .toEqual({ orgName: 'Zeno', storeName: 'Quán A', storeSlug: 'quan-a', storeCode: 'Q7' })
  })

  it('rejects too-short names', () => {
    expect(onboardingInputSchema.safeParse({ orgName: 'Z', storeName: 'Quán A', storeSlug: 'quan-a', storeCode: 'T01' }).success).toBe(false)
  })

  it('requires a store code: no default code (Decision 12)', () => {
    const base = { orgName: 'Zeno', storeName: 'Quán A', storeSlug: 'quan-a' }
    const missing = onboardingInputSchema.safeParse(base)
    expect(missing.success).toBe(false)
    expect(missing.error?.issues.map(i => i.path.join('.'))).toEqual(['storeCode'])

    const empty = onboardingInputSchema.safeParse({ ...base, storeCode: '   ' })
    expect(empty.error?.issues).toEqual([expect.objectContaining({ path: ['storeCode'], message: 'Cần nhập mã cửa hàng' })])

    const bad = onboardingInputSchema.safeParse({ ...base, storeCode: 'Q-7' })
    expect(bad.error?.issues).toEqual([expect.objectContaining({ path: ['storeCode'], message: STORE_CODE_FORMAT_MESSAGE })])
  })
})

describe('updateStoreInputSchema', () => {
  it('requires at least one field', () => {
    expect(updateStoreInputSchema.safeParse({}).success).toBe(false)
    expect(updateStoreInputSchema.parse({ isAcceptingOrders: true })).toEqual({ isAcceptingOrders: true })
  })

  it('strips unknown fields such as slug or orgId', () => {
    expect(updateStoreInputSchema.parse({ name: 'Quán B', orgId: 'x', slug: 'y' })).toEqual({ name: 'Quán B' })
  })
})

describe('storePauseInputSchema', () => {
  it.each([0, 30, 60])('accepts %i minutes', (minutes) => {
    expect(storePauseInputSchema.parse({ minutes })).toEqual({ minutes })
  })

  it.each([[-30], [15], [45], [90], [1440], [30.5], ['30'], [null], [undefined]])('rejects %j: staff only get the three fixed choices', (minutes) => {
    expect(storePauseInputSchema.safeParse({ minutes }).success).toBe(false)
  })

  it('needs the field and ignores anything else, so staff cannot slip other store settings through', () => {
    expect(storePauseInputSchema.safeParse({}).success).toBe(false)
    expect(storePauseInputSchema.parse({ minutes: 30, isAcceptingOrders: false, name: 'x' })).toEqual({ minutes: 30 })
  })
})
