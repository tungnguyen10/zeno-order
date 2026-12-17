import type { OrderStatus } from '#shared/enums'
import type { BoardOrder } from '#shared/types/orders'
import { mergeKitchenQueue } from '~/utils/kitchen'
import { cupKey } from '~/utils/order-board'

/** Hàng đợi của bếp = đơn mới + đơn đang làm, dựng từ hai bảng đơn để giữ nguyên optimistic update và xử lý xung đột. */
export function useKitchenQueue(storeId: Ref<string | null>) {
  const fresh = useOrderBoard(storeId)
  const doing = useOrderBoard(storeId)
  fresh.tab.value = 'new'
  doing.tab.value = 'doing'

  const orders = computed(() => mergeKitchenQueue(fresh.orders.value, doing.orders.value))
  const busyIds = computed(() => new Set([...fresh.busyIds.value, ...doing.busyIds.value]))
  /** Ly đang chờ server, khóa `cupKey(orderId, cupNo)`. */
  const busyCups = computed(() => new Set([...fresh.busyCups.value, ...doing.busyCups.value]))
  const loading = computed(() => fresh.loading.value || doing.loading.value)
  const loadError = computed(() => fresh.loadError.value ?? doing.loadError.value)
  const stale = computed(() => fresh.stale.value || doing.stale.value)
  /** Còn đơn ngoài trang đầu của một trong hai bảng: bếp xem tiếp ở trang Đơn hàng. */
  const hasMore = computed(() => fresh.nextCursor.value !== null || doing.nextCursor.value !== null)
  /** Đơn chưa ai nhận làm. */
  const waitingCount = computed(() => fresh.counts.value.new)
  const lastUpdated = computed(() => (fresh.lastUpdated.value && doing.lastUpdated.value ? fresh.lastUpdated.value : null))

  const reload = () => Promise.all([fresh.reload(), doing.reload()]).then(() => undefined)
  /**
   * Bảng "đang làm" trước, bảng "mới" sau: đơn vừa được nhận làm (ở máy này hay máy khác) vào bảng "đang làm" trước khi
   * rời bảng "mới", nên thẻ không biến mất rồi hiện lại làm xô các thẻ bên dưới.
   */
  async function refresh(force = false) {
    await doing.refresh(force)
    await fresh.refresh(force)
  }

  /** Bảng đang giữ thẻ trên màn: "đang làm" nếu có, vì `mergeKitchenQueue` ưu tiên bản của bảng này. */
  const boardOf = (order: BoardOrder) => (doing.orders.value.some(item => item.id === order.id) ? doing : fresh)
  const inBoard = (board: typeof fresh, order: BoardOrder) => board.orders.value.some(item => item.id === order.id)

  async function advance(order: BoardOrder, nextStatus: OrderStatus) {
    const board = boardOf(order)
    const other = board === fresh ? doing : fresh
    await board.advance(order, nextStatus)
    // Đơn vừa nhận làm phải sang cột "đang làm" ngay, không đợi lượt polling kế tiếp. Đơn còn sót ở bảng kia (vừa tick
    // ly đầu nên đã "đang làm" nhưng bảng "mới" chưa làm mới) cũng phải rời đi ngay.
    if (nextStatus === 'PREPARING' || inBoard(other, order)) await other.refresh(true)
  }

  /** Đơn vừa đổi trạng thái vì tick (hoặc tick lỗi): làm mới khi mọi ly của đơn đã có phản hồi. */
  const movedOrders = new Set<string>()

  /**
   * Tick/bỏ tick một ly. Thẻ đang hiện lấy từ bảng "đang làm" nếu có (`mergeKitchenQueue` ưu tiên bảng sau), nên tick
   * gửi qua đúng bảng đó để ô đổi ngay. Chỉ làm mới khi không còn ly nào của đơn đang chờ, để bản của server (chưa có
   * ly đang chờ) không xóa tạm dấu tick vừa bấm.
   */
  async function tickCup(order: BoardOrder, cupNo: number, done: boolean) {
    // Chạm lại ly đang chờ: xếp hàng ở đúng bảng đang gửi ly đó (thẻ có thể vừa sang bảng kia), lần gửi đầu lo làm mới.
    const key = cupKey(order.id, cupNo)
    const sending = [doing, fresh].find(board => board.busyCups.value.has(key))
    if (sending) {
      for (const board of [doing, fresh]) if (board !== sending) board.showCup(order.id, cupNo, done)
      await sending.tickCup(order, cupNo, done)
      return
    }
    const board = boardOf(order)
    const result = await board.tickCup(order, cupNo, done)
    if (!result || result.status !== order.status) movedOrders.add(order.id)
    const pending = [...busyCups.value].some(key => key.startsWith(`${order.id}#`))
    if (movedOrders.has(order.id) && !pending) {
      movedOrders.delete(order.id)
      await refresh(true)
    }
  }

  return {
    orders, busyIds, busyCups, loading, loadError, stale, hasMore, waitingCount, lastUpdated,
    newOrderIds: fresh.newOrderIds,
    preparingOrderIds: fresh.preparingOrderIds,
    guestCancels: fresh.guestCancels,
    reload, refresh, advance, tickCup,
  }
}
