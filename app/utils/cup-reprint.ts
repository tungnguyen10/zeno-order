/** Chọn tem để in lại (Giai đoạn 2, F8): theo món (mọi ly của món) hoặc theo ly. Thuần, để test được. */

/** Món đã chọn hết ly → true, chọn một phần → 'mixed', chưa chọn ly nào → false (dùng cho `aria-checked`). */
export function itemSelection(selected: ReadonlySet<number>, cupNos: readonly number[]): boolean | 'mixed' {
  const count = cupNos.filter(cupNo => selected.has(cupNo)).length
  if (count === 0) return false
  return count === cupNos.length ? true : 'mixed'
}

/** Chạm vào món: đang chọn hết thì bỏ hết, còn lại thì chọn hết ly của món. */
export function toggleItem(selected: ReadonlySet<number>, cupNos: readonly number[]): Set<number> {
  const next = new Set(selected)
  if (itemSelection(selected, cupNos) === true) cupNos.forEach(cupNo => next.delete(cupNo))
  else cupNos.forEach(cupNo => next.add(cupNo))
  return next
}

export function toggleCup(selected: ReadonlySet<number>, cupNo: number): Set<number> {
  const next = new Set(selected)
  if (next.has(cupNo)) next.delete(cupNo)
  else next.add(cupNo)
  return next
}

/** Nhãn nút xác nhận: "In 1 tem", "In 3 tem". */
export function reprintButtonLabel(count: number): string {
  return `In ${count} tem`
}
