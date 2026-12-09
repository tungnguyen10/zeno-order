export const ZONE_NAME_MAX = 60

export const byName = (a: { name: string }, b: { name: string }): number => a.name.localeCompare(b.name, 'vi')

export function sortWards<T extends { name: string }>(wards: T[]): T[] {
  return [...wards].sort(byName)
}

/** Tối đa 3 tên rồi "+N"; rút bớt tên cho vừa giới hạn, cắt "…" nếu một tên vẫn quá dài. */
export function zoneNameFromWards(names: string[]): string {
  if (names.length === 0) return ''
  for (let shown = Math.min(names.length, 3); shown >= 1; shown--) {
    const rest = names.length - shown
    const label = names.slice(0, shown).join(', ') + (rest > 0 ? ` +${rest}` : '')
    if (label.length <= ZONE_NAME_MAX) return label
  }
  const suffix = names.length > 1 ? ` +${names.length - 1}` : ''
  return names[0]!.slice(0, ZONE_NAME_MAX - suffix.length - 1) + '…' + suffix
}

export function autoZoneName(wards: { name: string }[]): string {
  return zoneNameFromWards(sortWards(wards).map(ward => ward.name))
}
