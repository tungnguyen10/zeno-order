import { describe, expect, it } from 'vitest'
import { autoZoneName, sortWards, ZONE_NAME_MAX, zoneNameFromWards } from '#shared/zone-name'

describe('zoneNameFromWards', () => {
  it('is empty for no wards and the bare name for one', () => {
    expect(zoneNameFromWards([])).toBe('')
    expect(zoneNameFromWards(['Phường Bến Thành'])).toBe('Phường Bến Thành')
  })
  it('joins up to three names and counts the rest', () => {
    expect(zoneNameFromWards(['Phường A', 'Phường B', 'Phường C'])).toBe('Phường A, Phường B, Phường C')
    expect(zoneNameFromWards(['Phường A', 'Phường B', 'Phường C', 'Phường D', 'Phường E'])).toBe('Phường A, Phường B, Phường C +2')
  })
  it('shows fewer names when the label would exceed the limit', () => {
    const long = 'Phường ' + 'x'.repeat(23)
    const label = zoneNameFromWards([long, long, long, long])
    expect(label).toBe(`${long} +3`)
    expect(label.length).toBeLessThanOrEqual(ZONE_NAME_MAX)
  })
  it('truncates a single oversized name with an ellipsis and keeps the count', () => {
    const label = zoneNameFromWards(['y'.repeat(100), 'Phường B'])
    expect(label).toHaveLength(ZONE_NAME_MAX)
    expect(label.endsWith('… +1')).toBe(true)
    expect(zoneNameFromWards(['y'.repeat(100)])).toHaveLength(ZONE_NAME_MAX)
  })
})

describe('sortWards / autoZoneName', () => {
  it('sorts Vietnamese names alphabetically without mutating the input', () => {
    const wards = [{ name: 'Phường Sài Gòn' }, { name: 'Phường Bến Thành' }]
    expect(sortWards(wards).map(w => w.name)).toEqual(['Phường Bến Thành', 'Phường Sài Gòn'])
    expect(wards[0]!.name).toBe('Phường Sài Gòn')
  })
  it('builds the same name whatever order the wards arrive in', () => {
    expect(autoZoneName([{ name: 'Phường Sài Gòn' }, { name: 'Phường Bến Thành' }])).toBe('Phường Bến Thành, Phường Sài Gòn')
  })
})
