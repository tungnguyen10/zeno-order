import type { OrderStatus } from '#shared/enums'
import type { BoardOrder } from '#shared/types/orders'
import { mergeKitchenQueue } from '~/utils/kitchen'

/** Hàng đợi của bếp = đơn mới + đơn đang làm, dựng từ hai bảng đơn để giữ nguyên optimistic update và xử lý xung đột. */
export function useKitchenQueue(storeId: Ref<string | null>) {
  const fresh = useOrderBoard(storeId)
  const doing = useOrderBoard(storeId)
  fresh.tab.value = 'new'
  doing.tab.value = 'doing'

  const orders = computed(() => mergeKitchenQueue(fresh.orders.value, doing.orders.value))
  const busyIds = computed(() => new Set([...fresh.busyIds.value, ...doing.busyIds.value]))
  const loading = computed(() => fresh.loading.value || doing.loading.value)
  const loadError = computed(() => fresh.loadError.value ?? doing.loadError.value)
  const stale = computed(() => fresh.stale.value || doing.stale.value)
  /** Còn đơn ngoài trang đầu của một trong hai bảng: bếp xem tiếp ở trang Đơn hàng. */
  const hasMore = computed(() => fresh.nextCursor.value !== null || doing.nextCursor.value !== null)
  /** Đơn chưa ai nhận làm. */
  const waitingCount = computed(() => fresh.counts.value.new)
  const lastUpdated = computed(() => (fresh.lastUpdated.value && doing.lastUpdated.value ? fresh.lastUpdated.value : null))

  const reload = () => Promise.all([fresh.reload(), doing.reload()]).then(() => undefined)
  const refresh = (force = false) => Promise.all([fresh.refresh(force), doing.refresh(force)]).then(() => undefined)

  async function advance(order: BoardOrder, nextStatus: OrderStatus) {
    const board = order.status === 'NEW' ? fresh : doing
    await board.advance(order, nextStatus)
    // Đơn vừa nhận làm phải sang cột "đang làm" ngay, không đợi lượt polling kế tiếp.
    if (nextStatus === 'PREPARING') await (board === fresh ? doing : fresh).refresh(true)
  }

  return {
    orders, busyIds, loading, loadError, stale, hasMore, waitingCount, lastUpdated,
    newOrderIds: fresh.newOrderIds,
    guestCancels: fresh.guestCancels,
    reload, refresh, advance,
  }
}
