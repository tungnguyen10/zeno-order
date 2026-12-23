import type { BoardOrder, OrderDetailResponse } from '#shared/types/orders'
import { autoPrintKey, markPrinted, wasPrinted, type AutoPrintKind } from '~/utils/auto-print'
import { detectNewOrderIds } from '~/utils/order-board'

export interface AutoPrintSource {
  /** Đơn mới (NEW) của cửa hàng, không phụ thuộc tab đang mở. */
  newIds: Ref<readonly string[]>
  /** Đơn đang làm (PREPARING), không phụ thuộc tab đang mở. */
  preparingIds: Ref<readonly string[]>
  /** Đơn đã xong (READY/DELIVERING), không phụ thuộc tab đang mở. Thiếu thì coi như rỗng. */
  readyIds?: Ref<readonly string[]>
  /** Đã có lần tải đầu: lần tải đầu chỉ ghi nhận, không in. */
  loaded: Ref<boolean>
  /** Đơn đang có sẵn trên màn; thiếu thì tải theo ID. */
  find: (id: string) => BoardOrder | undefined
}

/**
 * Tự in phiếu bếp khi có đơn mới và tem ly khi đơn vừa bắt đầu làm (Giai đoạn 2, F8). Dùng ở màn bếp và trang Đơn hàng.
 *
 * - Chỉ in đơn **mới xuất hiện** giữa hai lần polling, không in lúc trang vừa tải.
 * - Đơn đi thẳng từ "Chờ làm" sang "Xong" (tick ly duy nhất, "Xong cả đơn", hoặc cả hai bước lọt giữa hai lần polling)
 *   không bao giờ có mặt ở danh sách đang làm: lần trước còn là đơn mới, lần này đã xong thì cũng in tem. Đơn xong cũ
 *   quay lại danh sách (khi đơn khác rời đi) không phải đơn mới ở lần trước nên không in lại.
 * - Không dựa vào danh sách của tab đang mở: đơn không có trên màn thì tải theo ID (sửa lỗi Tier 1: đang xem tab khác
 *   thì đơn mới không được tự in).
 * - Nhiều tab trên cùng máy: chỉ tab giữ khóa Web Locks `zeno-autoprint:<cửa hàng>` mới in; danh sách đã in ở
 *   `localStorage` để tab nhận khóa sau không in lại. Giữa hai máy thì dựa vào cài đặt theo máy (chỉ bật ở một máy).
 */
export function useAutoPrint(storeId: Ref<string | null>, source: AutoPrintSource) {
  const printer = usePrinter()
  const api = useApi()
  const toast = useToast()

  /** Tab này đang giữ khóa tự in. */
  const leader = ref(false)
  let release: (() => void) | null = null
  let abort: AbortController | null = null

  function releaseLock() {
    abort?.abort()
    abort = null
    release?.()
    release = null
    leader.value = false
  }

  function requestLock(store: string) {
    const locks = typeof navigator === 'undefined' ? undefined : navigator.locks
    if (!locks) {
      // Trình duyệt cũ không có Web Locks: coi như tab duy nhất.
      leader.value = true
      return
    }
    const controller = new AbortController()
    abort = controller
    locks.request(`zeno-autoprint:${store}`, { signal: controller.signal }, () => new Promise<void>((resolve) => {
      if (controller.signal.aborted) return resolve()
      leader.value = true
      release = resolve
    })).catch(() => {
      // Bỏ chờ khóa khi đổi cửa hàng hoặc rời trang.
    })
  }

  let seenNew: Set<string> | null = null
  let seenPreparing: Set<string> | null = null
  let seenReady: Set<string> | null = null
  let queue: Promise<void> = Promise.resolve()

  onMounted(() => {
    watch(storeId, (id) => {
      releaseLock()
      seenNew = null
      seenPreparing = null
      seenReady = null
      if (id) requestLock(id)
    }, { immediate: true })
  })
  onBeforeUnmount(releaseLock)

  async function load(store: string, id: string): Promise<BoardOrder | null> {
    const local = source.find(id)
    if (local) return local
    try {
      const res = await api<OrderDetailResponse>(`/api/stores/${store}/orders/${id}`)
      return store === storeId.value ? res.order : null
    }
    catch {
      return null
    }
  }

  async function printOnce(store: string, kind: AutoPrintKind, id: string) {
    const key = autoPrintKey(kind, id)
    if (store !== storeId.value || !leader.value || wasPrinted(key)) return
    markPrinted(key)
    const order = await load(store, id)
    if (!order) return
    const ok = kind === 'ticket' ? await printer.print(order) : await printer.printLabels(order)
    if (!ok) {
      toast.add({
        color: 'warning',
        title: kind === 'ticket' ? 'Chưa tự in được phiếu bếp, kiểm tra máy in' : 'Chưa tự in được tem, kiểm tra máy in',
        description: 'In tay từ thẻ đơn sau khi máy in sẵn sàng.',
      })
    }
  }

  function enqueue(kind: AutoPrintKind, id: string) {
    const store = storeId.value
    if (!store) return
    // In lần lượt: máy in Bluetooth chỉ nhận một luồng ghi mỗi lúc.
    queue = queue.then(() => printOnce(store, kind, id)).catch(() => undefined)
  }

  const readyIds = source.readyIds ?? ref<readonly string[]>([])
  watch([source.newIds, source.preparingIds, readyIds, source.loaded], ([newIds, preparingIds, ready, loaded]) => {
    if (!loaded) return
    const wasNew = seenNew
    const freshNew = detectNewOrderIds(seenNew, newIds)
    const freshPreparing = detectNewOrderIds(seenPreparing, preparingIds)
    const skippedToReady = detectNewOrderIds(seenReady, ready).filter(id => wasNew?.has(id))
    seenNew = new Set(newIds)
    seenPreparing = new Set(preparingIds)
    seenReady = new Set(ready)
    if (!leader.value) return
    if (printer.autoPrint.value) freshNew.forEach(id => enqueue('ticket', id))
    if (printer.autoPrintLabels.value) [...freshPreparing, ...skippedToReady].forEach(id => enqueue('labels', id))
  })

  return { leader, settled: () => queue }
}
