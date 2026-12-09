import { formatVnd } from '#shared/money'

export interface PlaceZone { id: string, name: string, feeVnd: number, wards: { code: string, name: string }[] }
export interface PlaceChoice { zoneId: string, wardCode: string | null }

const WARD = 'w:'
const ZONE = 'z:'

/** Mỗi phường là một mục; khu vực cũ chưa có phường hiện theo tên. */
export function placeItems(zones: PlaceZone[]): { label: string, value: string }[] {
  return zones.flatMap(zone => zone.wards.length > 0
    ? zone.wards.map(ward => ({ label: `${ward.name} · ${formatVnd(zone.feeVnd)}`, value: `${WARD}${ward.code}` }))
    : [{ label: `${zone.name} · ${formatVnd(zone.feeVnd)}`, value: `${ZONE}${zone.id}` }])
}

export function parsePlace(value: string | undefined, zones: PlaceZone[]): PlaceChoice | null {
  if (!value) return null
  if (value.startsWith(WARD)) {
    const code = value.slice(WARD.length)
    const zone = zones.find(item => item.wards.some(ward => ward.code === code))
    return zone ? { zoneId: zone.id, wardCode: code } : null
  }
  if (value.startsWith(ZONE)) {
    const id = value.slice(ZONE.length)
    const zone = zones.find(item => item.id === id && item.wards.length === 0)
    return zone ? { zoneId: zone.id, wardCode: null } : null
  }
  return null
}

export function placeValue(zoneId: string | null, wardCode: string | null, zones: PlaceZone[]): string | undefined {
  if (!zoneId) return undefined
  const zone = zones.find(item => item.id === zoneId)
  if (!zone) return undefined
  if (zone.wards.length === 0) return `${ZONE}${zone.id}`
  return wardCode && zone.wards.some(ward => ward.code === wardCode) ? `${WARD}${wardCode}` : undefined
}

export function placeLabel(zones: PlaceZone[]): 'Phường/Xã' | 'Khu vực giao' {
  return zones.length > 0 && zones.every(zone => zone.wards.length > 0) ? 'Phường/Xã' : 'Khu vực giao'
}
