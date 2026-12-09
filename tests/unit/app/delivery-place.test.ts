import { describe, expect, it } from 'vitest'
import { formatVnd } from '#shared/money'
import { parsePlace, placeItems, placeLabel, placeValue, type PlaceZone } from '../../../app/utils/delivery-place'

const zones: PlaceZone[] = [
  { id: 'z1', name: 'Trung tâm', feeVnd: 15000, wards: [{ code: '26743', name: 'Phường Bến Thành' }, { code: '26740', name: 'Phường Sài Gòn' }] },
  { id: 'z2', name: 'Khu cũ', feeVnd: 20000, wards: [] },
]

describe('placeItems', () => {
  it('lists each ward with its zone fee and legacy zones by name', () => {
    expect(placeItems(zones)).toEqual([
      { label: `Phường Bến Thành · ${formatVnd(15000)}`, value: 'w:26743' },
      { label: `Phường Sài Gòn · ${formatVnd(15000)}`, value: 'w:26740' },
      { label: `Khu cũ · ${formatVnd(20000)}`, value: 'z:z2' },
    ])
  })
})

describe('parsePlace', () => {
  it('maps a ward back to its zone and a legacy zone to itself', () => {
    expect(parsePlace('w:26740', zones)).toEqual({ zoneId: 'z1', wardCode: '26740' })
    expect(parsePlace('z:z2', zones)).toEqual({ zoneId: 'z2', wardCode: null })
  })
  it('returns null for empty, unknown or malformed values', () => {
    expect(parsePlace(undefined, zones)).toBeNull()
    expect(parsePlace('w:1', zones)).toBeNull()
    expect(parsePlace('z:z1', zones)).toBeNull()
    expect(parsePlace('nonsense', zones)).toBeNull()
  })
})

describe('placeValue', () => {
  it('prefers the ward and falls back to a legacy zone', () => {
    expect(placeValue('z1', '26743', zones)).toBe('w:26743')
    expect(placeValue('z2', null, zones)).toBe('z:z2')
  })
  it('is undefined when the remembered choice no longer exists', () => {
    expect(placeValue('z1', '99999', zones)).toBeUndefined()
    expect(placeValue('z1', null, zones)).toBeUndefined()
    expect(placeValue('gone', null, zones)).toBeUndefined()
    expect(placeValue(null, null, zones)).toBeUndefined()
  })
})

describe('placeLabel', () => {
  it('says Phường/Xã only when every zone has wards', () => {
    expect(placeLabel([zones[0]!])).toBe('Phường/Xã')
    expect(placeLabel(zones)).toBe('Khu vực giao')
    expect(placeLabel([])).toBe('Khu vực giao')
  })
})
