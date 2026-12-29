import type { OrderStatus } from '#shared/enums'
import type { BoardOrder } from '#shared/types/orders'
import { mergeKitchenQueue } from '~/utils/kitchen'
import { cupKey } from '~/utils/order-board'

/**
 * Hàng đợi của bếp, chia ba cột theo bước làm: chờ làm (đơn mới), đang làm, xong (sẵn sàng/đang giao, chờ giao khách).
 * Dựng từ ba bảng đơn để giữ nguyên optimistic update và xử lý xung đột của bảng đơn.
 */
export function useKitchenQueue(storeId: Ref<string | null>) {
  const fresh = useOrderBoard(storeId)
  const doing = useOrderBoard(storeId)
  // Cột "Xong" lấy các đơn mới nhất: quầy còn nhiều đơn chưa giao thì đơn vừa xong vẫn hiện (như TV bếp), đơn cũ hơn
  // vẫn tính trong số đếm và xem ở trang Đơn hàng.
  const ready = useOrderBoard(storeId, { sort: 'newest' })
  fresh.tab.value = 'new'
  doing.tab.value = 'doing'
  ready.tab.value = 'ready'
  const boards = [fresh, doing, ready]

  /** Đơn đã xong, chờ giao: chờ lâu nhất lên đầu. Đơn đã sang đây không quay lại bếp được nữa. */
  const done = computed(() => mergeKitchenQueue([], ready.orders.value))
  /**
   * Đơn bếp còn phải làm (mới + đang làm), chờ lâu nhất lên đầu. Bỏ đơn đã có ở cột "Xong": bảng "xong" làm mới trước
   * nên có lúc đơn vừa xong còn sót ở bảng "đang làm" trong một lượt.
   */
  const orders = computed(() => {
    const finished = new Set(done.value.map(order => order.id))
    return mergeKitchenQueue(fresh.orders.value, doing.orders.value).filter(order => !finished.has(order.id))
  })
  /** Cột "Chờ làm" / "Đang làm" theo trạng thái thật của đơn (đơn vừa nhận làm đổi cột ngay, không đợi polling). */
  const waiting = computed(() => orders.value.filter(order => order.status === 'NEW'))
  const preparing = computed(() => orders.value.filter(order => order.status !== 'NEW'))
  const busyIds = computed(() => new Set(boards.flatMap(board => [...board.busyIds.value])))
  /** Ly đang chờ server, khóa `cupKey(orderId, cupNo)`. */
  const busyCups = computed(() => new Set([...fresh.busyCups.value, ...doing.busyCups.value]))
  const loading = computed(() => boards.some(board => board.loading.value))
  const loadError = computed(() => fresh.loadError.value ?? doing.loadError.value ?? ready.loadError.value)
  const stale = computed(() => boards.some(board => board.stale.value))
  /** Còn đơn ngoài trang đầu của một bảng: bếp xem tiếp ở trang Đơn hàng. */
  const hasMore = computed(() => boards.some(board => board.nextCursor.value !== null))
  /** Đơn chưa ai nhận làm. */
  const waitingCount = computed(() => fresh.counts.value.new)
  const lastUpdated = computed(() => (boards.every(board => board.lastUpdated.value) ? fresh.lastUpdated.value : null))

  const reload = () => Promise.all(boards.map(board => board.reload())).then(() => undefined)
  /**
   * Làm mới theo chiều đơn đi: "xong" trước, rồi "đang làm", rồi "mới". Đơn vừa chuyển bước (ở máy này hay máy khác)
   * vào cột sau trước khi rời cột trước, nên thẻ không biến mất rồi hiện lại làm xô các thẻ bên dưới.
   */
  async function refresh(force = false) {
    await ready.refresh(force)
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
    // Đơn vừa xong phải hiện ngay ở cột "Xong", không đợi lượt polling kế tiếp.
    if (nextStatus === 'READY') await ready.refresh(true)
    // Đơn vừa nhận làm phải sang cột "đang làm" ngay. Đơn còn sót ở bảng kia (vừa tick ly đầu nên đã "đang làm" nhưng
    // bảng "mới" chưa làm mới) cũng phải rời đi ngay.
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

  /** "Gọi lại số" cho đơn mang đi đã xong, từ cột "Xong". */
  const call = (order: BoardOrder) => ready.call(order)

  return {
    orders, waiting, preparing, done, busyIds, busyCups, loading, loadError, stale, hasMore, waitingCount, lastUpdated,
    callLocked: ready.callLocked,
    newOrderIds: fresh.newOrderIds,
    preparingOrderIds: fresh.preparingOrderIds,
    readyOrderIds: fresh.readyOrderIds,
    guestCancels: fresh.guestCancels,
    tableRequests: fresh.tableRequests,
    resolveRequest: fresh.resolveRequest,
    reload, refresh, advance, tickCup, call,
  }
}
