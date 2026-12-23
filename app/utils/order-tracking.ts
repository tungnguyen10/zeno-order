import type { FulfillmentType, OrderStatus } from '#shared/enums'
import type { PublicOrderView } from '#shared/types/order'
import { customerStatusLabel, orderProgressSteps } from './order-labels'
import { readyMessage } from './ready-alert'

/**
 * Timeline trạng thái đơn trên trang theo dõi của khách (`/o/[token]`), kiểu app đặt đồ ăn:
 * thẻ trạng thái lớn ở trên (biểu tượng, câu chính, câu phụ, thanh tiến độ) và danh sách bước có giờ bên dưới.
 */

export type TrackingStepState = 'done' | 'current' | 'todo' | 'cancelled'

export interface TrackingStep {
  status: OrderStatus
  title: string
  icon: string
  state: TrackingStepState
  /** Giờ vào bước này (ISO); null nếu chưa tới, hoặc tới nhưng không có sự kiện (bước bị bỏ qua, đơn cũ). */
  at: string | null
  /** Câu phụ, chỉ có ở bước đang diễn ra. */
  hint: string | null
}

export type TrackingTone = 'active' | 'success' | 'warning' | 'error'

export interface TrackingHeadline {
  title: string
  hint: string | null
  icon: string
  tone: TrackingTone
}

type TrackingView = Pick<PublicOrderView, 'status' | 'fulfillmentType' | 'paymentMethod' | 'timeline' | 'createdAt' | 'cupsDone' | 'cupsTotal'>

export function stepIcon(status: OrderStatus, fulfillmentType: FulfillmentType): string {
  switch (status) {
    case 'AWAITING_PAYMENT': return 'i-lucide-qr-code'
    case 'NEW': return 'i-lucide-receipt-text'
    case 'PREPARING': return 'i-lucide-cup-soda'
    case 'READY':
      if (fulfillmentType === 'DINE_IN') return 'i-lucide-hand-platter'
      return fulfillmentType === 'DELIVERY' ? 'i-lucide-package-check' : 'i-lucide-shopping-bag'
    case 'DELIVERING': return 'i-lucide-bike'
    case 'COMPLETED': return 'i-lucide-circle-check-big'
    case 'CANCELLED': return 'i-lucide-circle-x'
  }
}

/** Tên bước trên timeline: ngắn, đọc được cả khi đã qua lẫn khi chưa tới. */
export function stepTitle(status: OrderStatus, fulfillmentType: FulfillmentType): string {
  switch (status) {
    case 'AWAITING_PAYMENT': return 'Chuyển khoản'
    case 'NEW': return 'Đã gửi quán'
    case 'PREPARING': return 'Đang làm món'
    case 'READY':
      if (fulfillmentType === 'PICKUP') return 'Sẵn sàng lấy món'
      return 'Món đã xong'
    case 'DELIVERING': return 'Đang giao'
    case 'COMPLETED':
      if (fulfillmentType === 'DELIVERY') return 'Đã giao'
      return fulfillmentType === 'DINE_IN' ? 'Đã phục vụ' : 'Đã nhận món'
    case 'CANCELLED': return 'Đơn đã hủy'
  }
}

export function stepHint(view: TrackingView): string | null {
  switch (view.status) {
    case 'AWAITING_PAYMENT': return 'Quán bắt đầu làm món khi nhận được tiền'
    case 'NEW': return 'Quán đã nhận đơn, sắp bắt đầu làm'
    case 'PREPARING':
      return view.cupsTotal > 1 ? `Đã xong ${view.cupsDone}/${view.cupsTotal} ly` : 'Món của bạn đang được pha chế'
    case 'READY': return readyMessage(view.fulfillmentType)
    case 'DELIVERING': return 'Món đang trên đường đến bạn'
    case 'COMPLETED': return 'Cảm ơn bạn, hẹn gặp lại!'
    case 'CANCELLED': return null
  }
}

export function trackingHeadline(view: TrackingView): TrackingHeadline {
  const tone: TrackingTone = view.status === 'CANCELLED'
    ? 'error'
    : view.status === 'AWAITING_PAYMENT'
      ? 'warning'
      : view.status === 'READY' || view.status === 'COMPLETED' ? 'success' : 'active'
  return {
    title: customerStatusLabel(view.status, view.fulfillmentType),
    hint: stepHint(view),
    icon: stepIcon(view.status, view.fulfillmentType),
    tone,
  }
}

function plannedSteps(view: TrackingView): OrderStatus[] {
  const steps = orderProgressSteps(view.fulfillmentType)
  return view.paymentMethod === 'BANK_QR' ? ['AWAITING_PAYMENT', ...steps] : steps
}

/**
 * Các bước của đơn. Bước đã qua là `done` (kể cả bước bị bỏ qua, ví dụ "Mới" → "Sẵn sàng"), bước hiện tại là `current`
 * (riêng "Hoàn tất" là `done`), còn lại `todo`. Đơn đã hủy: giữ các bước đã tới rồi thêm bước "Đơn đã hủy".
 */
export function trackingSteps(view: TrackingView): TrackingStep[] {
  const planned = plannedSteps(view)
  const reachedAt = new Map(view.timeline.map(step => [step.status, step.at]))
  // Đơn cũ không có sự kiện CREATED: bước đầu lấy giờ tạo đơn.
  if (!reachedAt.has(planned[0]!)) reachedAt.set(planned[0]!, view.createdAt)

  const make = (status: OrderStatus, state: TrackingStepState, hint: string | null = null): TrackingStep => ({
    status,
    title: stepTitle(status, view.fulfillmentType),
    icon: stepIcon(status, view.fulfillmentType),
    state,
    at: state === 'todo' ? null : reachedAt.get(status) ?? null,
    hint,
  })

  if (view.status === 'CANCELLED') {
    const lastReached = planned.reduce((last, status, index) => (reachedAt.has(status) ? index : last), 0)
    return [
      ...planned.slice(0, lastReached + 1).map(status => make(status, 'done')),
      make('CANCELLED', 'cancelled'),
    ]
  }

  const currentIndex = planned.indexOf(view.status)
  return planned.map((status, index) => {
    if (index < currentIndex || view.status === 'COMPLETED') return make(status, 'done')
    if (index === currentIndex) return make(status, 'current', stepHint(view))
    return make(status, 'todo')
  })
}

const CLOCK = new Intl.DateTimeFormat('vi-VN', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Ho_Chi_Minh' })

/** Giờ:phút theo giờ Việt Nam, ví dụ `09:05`. */
export function formatClock(iso: string): string {
  const parts = Object.fromEntries(CLOCK.formatToParts(new Date(iso)).map(part => [part.type, part.value]))
  return `${parts.hour}:${parts.minute}`
}
