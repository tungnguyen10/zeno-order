import { describe, expect, it } from 'vitest'
import { findWard, listProvinces, listWards, VN_ADMIN_META } from '#shared/vn-admin'

describe('vn-admin dataset', () => {
  it('has the 34 provinces of the two-tier structure', () => {
    expect(listProvinces()).toHaveLength(34)
    expect(listProvinces().find(p => p.code === '79')?.name).toBe('Thành phố Hồ Chí Minh')
  })

  it('has unique ward codes in the accepted format, each with a name', () => {
    const codes = new Set<string>()
    for (const province of listProvinces()) {
      for (const ward of listWards(province.code)) {
        expect(ward.code).toMatch(/^\d{1,8}$/)
        expect(ward.name.length).toBeGreaterThan(0)
        expect(codes.has(ward.code)).toBe(false)
        codes.add(ward.code)
      }
    }
    expect(codes.size).toBeGreaterThan(3000)
  })

  it('records where and when the snapshot was taken', () => {
    expect(VN_ADMIN_META.source).toContain('provinces.open-api.vn')
    expect(VN_ADMIN_META.generatedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })
})

describe('findWard', () => {
  it('returns the ward with its province', () => {
    expect(findWard('26743')).toEqual({ code: '26743', name: 'Phường Bến Thành', provinceCode: '79' })
  })
  it('returns null for unknown or malformed codes', () => {
    expect(findWard('0')).toBeNull()
    expect(findWard('abc')).toBeNull()
    expect(findWard('')).toBeNull()
  })
})

describe('listWards', () => {
  it('lists the wards of one province and nothing for an unknown one', () => {
    expect(listWards('79').some(w => w.code === '26743')).toBe(true)
    expect(listWards('999')).toEqual([])
  })
})
