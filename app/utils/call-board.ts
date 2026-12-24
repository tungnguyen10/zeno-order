import { shortOrderNumber } from '#shared/order-number'
import type { CallBoardResponse, CallItem } from '#shared/types/orders'

/**
 * Số ở cột "Mời nhận món" chờ từ chừng này phút thì chuyển sang cảnh báo, để nhân viên gọi lại hoặc cất đồ uống.
 * Hằng số riêng của màn gọi số, không dùng chung ngưỡng thời gian nấu của bếp (app/utils/kitchen.ts).
 */
export const READY_WAIT_LATE_MIN = 10

export interface CallDiff {
  /** Số vừa sang "Mời nhận món". */
  newlyReady: CallItem[]
  /** Số đang chờ vừa được nhân viên bấm "Gọi lại số". */
  recalled: CallItem[]
}

/** So hai lần tải. Lần tải đầu (`prev` null) không báo gì, để mở màn hình không kêu cho mọi số đang có. */
export function diffCalls(prev: Pick<CallBoardResponse, 'ready'> | null, next: Pick<CallBoardResponse, 'ready'>): CallDiff {
  if (!prev) return { newlyReady: [], recalled: [] }
  const before = new Map(prev.ready.map(item => [item.id, item]))
  const newlyReady: CallItem[] = []
  const recalled: CallItem[] = []
  for (const item of next.ready) {
    const old = before.get(item.id)
    if (!old) newlyReady.push(item)
    else if (item.lastCalledAt && item.lastCalledAt !== old.lastCalledAt) recalled.push(item)
  }
  return { newlyReady, recalled }
}

const DIGIT_WORDS = ['không', 'một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám', 'chín']

/** Câu đọc to, đọc từng chữ số cho rõ ở quầy ồn: "Mời số không không bốn hai nhận món". */
export function speakText(item: Pick<CallItem, 'dailyNumber'>): string {
  const digits = [...shortOrderNumber(item.dailyNumber)].map(digit => DIGIT_WORDS[Number(digit)]).join(' ')
  return `Mời số ${digits} nhận món`
}

/** Số phút đã chờ kể từ lúc xong món; `nowMs` đã hiệu chỉnh theo đồng hồ server. */
export function readyWaitMinutes(readyAt: string | null, nowMs: number): number {
  if (!readyAt) return 0
  const at = Date.parse(readyAt)
  if (Number.isNaN(at)) return 0
  return Math.max(0, Math.floor((nowMs - at) / 60_000))
}

export type ReadyWaitLevel = 'ok' | 'late'

export function readyWaitLevel(minutes: number): ReadyWaitLevel {
  return minutes >= READY_WAIT_LATE_MIN ? 'late' : 'ok'
}

export function readyWaitLabel(minutes: number): string {
  if (minutes < 1) return 'Vừa xong'
  if (minutes < 60) return `Xong ${minutes} phút trước`
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return rest === 0 ? `Xong ${hours} giờ trước` : `Xong ${hours} giờ ${rest} phút trước`
}
