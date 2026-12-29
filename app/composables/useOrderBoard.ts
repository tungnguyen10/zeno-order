import type { OrderStatus } from '#shared/enums'
import { CUP_TICK_STATUSES, type BoardTab } from '#shared/order-flow'
import { shortOrderNumber } from '#shared/order-number'
import type { BoardOrder, BoardResponse, CupTickResult, GuestCancelNotice, TableRequestNotice } from '#shared/types/orders'
import { applyCupDone, applyStatus, cupKey, emptyCounts, mergePage, shiftCounts, type TabCounts } from '~/utils/order-board'
import { orderActionToast } from '~/utils/order-view'

const PAGE = 30
const MAX_REFRESH = 100
const CALL_COOLDOWN_MS = 5000
const CALL_RATE_LIMITED_LOCK_MS = 60_000

/** `sort: 'newest'`: lấy các đơn mới nhất trước (cột "Xong" của bếp); mặc định chờ lâu nhất trước. */
export function useOrderBoard(storeId: Ref<string | null>, options: { sort?: 'oldest' | 'newest' } = {}) {
  const api = useApi()
  const toast = useToast()

  const tab = ref<BoardTab>('new')
  const orders = ref<BoardOrder[]>([])
  const counts = ref<TabCounts>(emptyCounts())
  const newOrderIds = ref<string[]>([])
  const preparingOrderIds = ref<string[]>([])
  const readyOrderIds = ref<string[]>([])
  const guestCancels = ref<GuestCancelNotice[]>([])
  const tableRequests = ref<TableRequestNotice[]>([])
  /** Yêu cầu vừa bấm "Xong": ẩn ngay, kể cả khi lượt polling đang chạy dở còn trả về nó. */
  const resolvedRequests = new Set<string>()
  const nextCursor = ref<string | null>(null)
  const loading = ref(false)
  const loadingMore = ref(false)
  const loadError = ref<string | null>(null)
  const stale = ref(false)
  const lastUpdated = ref<string | null>(null)
  const busyIds = ref<Set<string>>(new Set())
  /** Ly đang chờ server (`cupKey`): chạm lại ô đó thì bỏ qua, các ly khác vẫn tick được ngay. */
  const busyCups = ref<Set<string>>(new Set())

  // Mỗi thao tác/tải mới tăng version; phản hồi cũ hơn version hiện tại bị bỏ để không ghi đè trạng thái mới.
  let version = 0
  let reloadEpoch = 0
  const pendingStores = new Map<string, string>()
  let refreshing = false
  let refreshSequence = 0
  let pageSequence = 0
  let loadedStore: string | null = null
  const scope = () => `${storeId.value}:${tab.value}`

  const base = () => `/api/stores/${storeId.value}/orders`
  const sort = options.sort === 'newest' ? { sort: 'newest' as const } : {}

  function invalidatePage() {
    pageSequence++
    loadingMore.value = false
  }

  function applyResponse(res: BoardResponse) {
    invalidatePage()
    loadError.value = null
    orders.value = res.orders
    nextCursor.value = res.nextCursor
    counts.value = res.counts
    newOrderIds.value = res.newOrderIds
    // Server cũ (đang deploy dở) chưa có trường này.
    preparingOrderIds.value = res.preparingOrderIds ?? []
    readyOrderIds.value = res.readyOrderIds ?? []
    guestCancels.value = res.guestCancels ?? []
    tableRequests.value = (res.tableRequests ?? []).filter(request => !resolvedRequests.has(request.id))
    lastUpdated.value = res.serverTime
    stale.value = false
  }

  async function reload() {
    reloadEpoch++
    const mine = ++version
    refreshSequence++
    const context = scope()
    refreshing = false
    invalidatePage()
    stale.value = false
    if (loadedStore !== storeId.value) {
      counts.value = emptyCounts()
      newOrderIds.value = []
      preparingOrderIds.value = []
      readyOrderIds.value = []
      guestCancels.value = []
      tableRequests.value = []
      resolvedRequests.clear()
      lastUpdated.value = null
      loadedStore = storeId.value
    }
    if (!storeId.value) {
      orders.value = []
      nextCursor.value = null
      loading.value = false
      loadError.value = null
      return
    }
    loading.value = true
    loadError.value = null
    orders.value = []
    nextCursor.value = null
    try {
      const res = await api<BoardResponse>(base(), { query: { tab: tab.value, limit: PAGE, ...sort } })
      if (mine === version && context === scope()) applyResponse(res)
    }
    catch (err) {
      if (mine === version && context === scope()) loadError.value = extractApiError(err).message
    }
    finally {
      if (mine === version) loading.value = false
    }
  }

  async function refresh(force = false) {
    if (!storeId.value || loading.value || (refreshing && !force)) return
    if ([...pendingStores.values()].includes(storeId.value)) return
    refreshing = true
    const mine = version
    const sequence = ++refreshSequence
    const context = scope()
    try {
      const limit = Math.min(MAX_REFRESH, Math.max(PAGE, orders.value.length))
      const res = await api<BoardResponse>(base(), { query: { tab: tab.value, limit, ...sort } })
      if (mine === version && sequence === refreshSequence && context === scope()) applyResponse(res)
    }
    catch {
      if (mine === version && sequence === refreshSequence && context === scope()) stale.value = true
    }
    finally {
      if (sequence === refreshSequence) refreshing = false
    }
  }

  async function loadMore() {
    if (!nextCursor.value || loadingMore.value || !storeId.value) return
    const mine = version
    const context = scope()
    const page = ++pageSequence
    loadingMore.value = true
    try {
      const res = await api<BoardResponse>(base(), { query: { tab: tab.value, cursor: nextCursor.value, limit: PAGE, ...sort } })
      if (mine !== version || context !== scope() || page !== pageSequence) return
      orders.value = mergePage(orders.value, res.orders)
      nextCursor.value = res.nextCursor
    }
    catch (err) {
      if (mine === version && context === scope() && page === pageSequence) toast.add({ color: 'error', title: extractApiError(err).message })
    }
    finally {
      if (page === pageSequence) loadingMore.value = false
    }
  }

  function setBusy(id: string, on: boolean) {
    const next = new Set(busyIds.value)
    if (on) {
      next.add(id)
      pendingStores.set(id, storeId.value!)
    }
    else {
      next.delete(id)
      pendingStores.delete(id)
    }
    busyIds.value = next
  }

  async function act(order: BoardOrder, optimistic: () => void, request: () => Promise<unknown>) {
    if (!storeId.value || busyIds.value.has(order.id)) return
    const context = scope()
    const store = storeId.value
    const epoch = reloadEpoch
    setBusy(order.id, true)
    invalidatePage()
    version++
    const snapshot = { orders: orders.value, counts: counts.value }
    optimistic()
    try {
      await request()
    }
    catch (err) {
      if (context === scope() && epoch === reloadEpoch) {
        toast.add(orderActionToast(err))
        // Roll back this card only; another card may have been updated concurrently.
        const previous = snapshot.orders.find(item => item.id === order.id)
        if (previous) {
          const remaining = orders.value.filter(item => item.id !== order.id)
          remaining.splice(Math.min(snapshot.orders.indexOf(previous), remaining.length), 0, previous)
          orders.value = remaining
        }
        if (busyIds.value.size === 1) counts.value = snapshot.counts
      }
    }
    finally {
      setBusy(order.id, false)
      if (store === storeId.value && context === scope() && epoch === reloadEpoch) {
        version++
        await refresh(true)
      }
    }
  }

  function setCupBusy(key: string, on: boolean) {
    const next = new Set(busyCups.value)
    if (on) {
      next.add(key)
      // Chặn lượt làm mới trong lúc chờ, để danh sách cũ của server không xóa dấu tick vừa bấm.
      pendingStores.set(key, storeId.value!)
    }
    else {
      next.delete(key)
      pendingStores.delete(key)
    }
    busyCups.value = next
  }

  function mapOrder(id: string, update: (order: BoardOrder) => BoardOrder) {
    orders.value = orders.value.map(item => (item.id === id ? update(item) : item))
  }

  /** Chỉ đổi ô trên màn (không gửi): bảng kia đang gửi ly này nhưng thẻ đang hiện lấy từ bảng này. */
  function showCup(orderId: string, cupNo: number, done: boolean) {
    mapOrder(orderId, item => applyCupDone(item, cupNo, done))
  }

  /** Lần chạm mới nhất vào một ly đang chờ server (`cupKey` → xong/chưa xong): gửi khi lần trước có phản hồi. */
  const wantedCups = new Map<string, boolean>()

  /**
   * Bếp tick/bỏ tick một ly. Ô đổi ngay (lạc quan), lỗi thì trả ô về như cũ và báo.
   * Chạm lại ô đang chờ server (tick nhầm rồi bỏ ngay) không bị bỏ qua: ô đổi ngay, lần chạm sau cùng được gửi khi lần
   * trước xong, nên server luôn khớp với ô bếp đang thấy.
   * Tick ly đầu làm đơn sang "Đang làm": thẻ giữ nguyên chỗ (vẫn tick tiếp được), lượt làm mới sau mới chuyển bảng.
   * Tick ly cuối làm đơn sang "Sẵn sàng": thẻ rời danh sách.
   * Trả kết quả cuối của server, hoặc `null` khi bị bỏ qua, chỉ xếp hàng hay lỗi.
   */
  async function tickCup(order: BoardOrder, cupNo: number, done: boolean): Promise<CupTickResult | null> {
    const key = cupKey(order.id, cupNo)
    if (!storeId.value || busyIds.value.has(order.id)) return null
    if (busyCups.value.has(key)) {
      wantedCups.set(key, done)
      mapOrder(order.id, item => applyCupDone(item, cupNo, done))
      return null
    }
    const result = await sendCupTick(order, cupNo, done)
    const wanted = wantedCups.get(key)
    wantedCups.delete(key)
    // Đơn đã sang "Sẵn sàng" thì không bỏ tick được nữa: thẻ đã rời màn bếp, nhân viên xử lý ở trang Đơn hàng.
    if (result && wanted !== undefined && wanted !== result.done && CUP_TICK_STATUSES.includes(result.status)) {
      const latest = orders.value.find(item => item.id === order.id)
      if (latest) return tickCup(latest, cupNo, wanted)
    }
    return result
  }

  async function sendCupTick(order: BoardOrder, cupNo: number, done: boolean): Promise<CupTickResult | null> {
    const key = cupKey(order.id, cupNo)
    const context = scope()
    const store = storeId.value
    const epoch = reloadEpoch
    const current = () => context === scope() && epoch === reloadEpoch && store === storeId.value
    setCupBusy(key, true)
    invalidatePage()
    version++
    mapOrder(order.id, item => applyCupDone(item, cupNo, done))
    try {
      const result = await api<CupTickResult>(`${base()}/${order.id}/cups/${cupNo}`, { method: 'PATCH', body: { done } })
      if (current()) {
        const before = orders.value.find(item => item.id === order.id)
        if (before && before.status !== result.status) {
          counts.value = shiftCounts(counts.value, before.status, result.status)
          if (CUP_TICK_STATUSES.includes(result.status)) mapOrder(order.id, item => ({ ...item, status: result.status }))
          else orders.value = orders.value.filter(item => item.id !== order.id)
          if (result.status === 'READY') {
            toast.add({ color: 'success', icon: 'i-lucide-circle-check', title: `Đơn ${shortOrderNumber(order.dailyNumber)} đã xong`, description: `Đủ ${result.cupsTotal} ly, đơn chuyển sang Sẵn sàng.` })
          }
        }
      }
      return result
    }
    catch (err) {
      // Lần chạm đang xếp hàng cũng bỏ: ô về đúng trạng thái server đang giữ.
      wantedCups.delete(key)
      if (current()) {
        toast.add(orderActionToast(err))
        mapOrder(order.id, item => applyCupDone(item, cupNo, !done))
      }
      return null
    }
    finally {
      setCupBusy(key, false)
      if (current()) version++
    }
  }

  function advance(order: BoardOrder, nextStatus: OrderStatus, opts: { collectCash?: boolean } = {}) {
    const collectCash = opts.collectCash === true
    return act(
      order,
      () => {
        const moved = applyStatus(orders.value, order.id, nextStatus, tab.value)
        orders.value = collectCash
          ? moved.map(item => (item.id === order.id ? { ...item, paymentStatus: 'PAID' as const } : item))
          : moved
        counts.value = shiftCounts(counts.value, order.status, nextStatus)
      },
      () => api<unknown>(`${base()}/${order.id}/status`, {
        method: 'PATCH',
        body: { expectedStatus: order.status, nextStatus, ...(collectCash ? { collectCash: true } : {}) },
      }),
    )
  }

  function markPaid(order: BoardOrder) {
    return act(
      order,
      () => {
        orders.value = orders.value.map(item => (item.id === order.id ? { ...item, paymentStatus: 'PAID' as const } : item))
      },
      () => api<unknown>(`${base()}/${order.id}/mark-paid`, { method: 'POST', body: { expectedPaymentStatus: order.paymentStatus, method: 'CASH' } }),
    )
  }

  /** Đơn vừa được "Gọi lại số": khóa nút vài giây để không bấm dồn (server cũng giới hạn theo đơn). */
  const callLocked = ref<Set<string>>(new Set())
  function lockCall(id: string, ms: number) {
    callLocked.value = new Set([...callLocked.value, id])
    setTimeout(() => {
      const next = new Set(callLocked.value)
      next.delete(id)
      callLocked.value = next
    }, ms)
  }

  /** "Gọi lại số" cho đơn mang đi đã xong: màn gọi số (thiết bị khác) kêu ở lượt polling kế tiếp. */
  async function call(order: BoardOrder) {
    if (!storeId.value || callLocked.value.has(order.id)) return
    lockCall(order.id, CALL_COOLDOWN_MS)
    const number = shortOrderNumber(order.dailyNumber)
    try {
      await api<unknown>(`${base()}/${order.id}/call`, { method: 'POST' })
      toast.add({ color: 'success', icon: 'i-lucide-megaphone', title: `Đã gọi ${number}` })
    }
    catch (err) {
      const error = extractApiError(err)
      if (error.code === 'RATE_LIMITED') {
        lockCall(order.id, CALL_RATE_LIMITED_LOCK_MS)
        toast.add({ color: 'warning', title: `Đã gọi ${number} nhiều lần`, description: 'Đợi ít phút rồi gọi lại.' })
      }
      else {
        toast.add(orderActionToast(err))
        await refresh(true)
      }
    }
  }

  /** Nhân viên đã tới bàn / đã thu tiền: bỏ yêu cầu khỏi danh sách ngay, server ghi nhận sau. */
  async function resolveRequest(request: TableRequestNotice) {
    if (!storeId.value || resolvedRequests.has(request.id)) return
    resolvedRequests.add(request.id)
    tableRequests.value = tableRequests.value.filter(item => item.id !== request.id)
    try {
      await api<unknown>(`/api/stores/${storeId.value}/table-requests/${request.id}/done`, { method: 'POST' })
    }
    catch (err) {
      resolvedRequests.delete(request.id)
      toast.add(orderActionToast(err))
      await refresh(true)
    }
  }

  return {
    tab, orders, counts, newOrderIds, preparingOrderIds, readyOrderIds, guestCancels, tableRequests, nextCursor, loading, loadingMore, loadError, stale, lastUpdated, busyIds, busyCups, callLocked,
    reload, refresh, loadMore, advance, markPaid, call, tickCup, showCup, resolveRequest,
  }
}
