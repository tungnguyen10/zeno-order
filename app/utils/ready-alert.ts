import type { FulfillmentType, OrderStatus } from '#shared/enums'

/** Chỉ báo đúng lúc đơn *chuyển* sang READY. Lần tải đầu (prev = null) không báo, vì khách mở lại link thì đã thấy banner. */
export function becameReady(prev: OrderStatus | null, next: OrderStatus | null): boolean {
  return prev !== null && prev !== 'READY' && next === 'READY'
}

export function readyMessage(fulfillmentType: FulfillmentType): string {
  switch (fulfillmentType) {
    case 'PICKUP': return 'Mời bạn ra quầy nhận món'
    case 'DINE_IN': return 'Nhân viên đang mang món ra bàn'
    case 'DELIVERY': return 'Món đã xong, đang chờ giao'
  }
}

/** Rung ngắn hai nhịp; iOS không hỗ trợ nên cần kiểm tra trước khi gọi. */
export const READY_VIBRATION = [200, 100, 200]
