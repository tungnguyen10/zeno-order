import type { CallBoardResponse, CallItem } from '#shared/types/orders'
import { diffCalls } from '~/utils/call-board'

/** Mất kết nối lâu hơn chừng này thì báo "không cập nhật được" (polling 3 giây). */
const STALE_AFTER_MS = 15_000

/**
 * Dữ liệu màn gọi số. Trang tự gọi `refresh` theo chu kỳ (useVisiblePolling 3 giây). Mỗi lần tải so với lần trước để
 * báo số mới xong hoặc số vừa được gọi lại (`onCall`), nên đúng thiết bị đang mở màn gọi số sẽ kêu dù người bấm ở máy
 * khác. Lần tải đầu không báo.
 */
export function useCallBoard(storeId: Ref<string | null>, onCall: (items: CallItem[]) => void = () => {}) {
  const api = useApi()
  const preparing = ref<CallItem[]>([])
  const ready = ref<CallItem[]>([])
  const loading = ref(true)
  const loadError = ref<string | null>(null)
  const lastSuccessAt = ref<number | null>(null)
  /** `serverTime − Date.now()` ở lần tải gần nhất, để tính thời gian chờ theo đồng hồ server. */
  const skewMs = ref(0)
  /** Số vừa xong/được gọi lại gần nhất: nhấp nháy ngắn. */
  const highlightId = ref<string | null>(null)
  const now = ref(Date.now())

  let previous: CallBoardResponse | null = null
  let loadedStore: string | null = null
  let version = 0

  const stale = computed(() => lastSuccessAt.value !== null && now.value - lastSuccessAt.value > STALE_AFTER_MS)

  async function refresh() {
    now.value = Date.now()
    const store = storeId.value
    if (!store) return
    if (store !== loadedStore) {
      // Đổi cửa hàng: coi như lần tải đầu, không kêu cho các số đang có.
      previous = null
      loadedStore = store
      preparing.value = []
      ready.value = []
      loading.value = true
      lastSuccessAt.value = null
    }
    const mine = ++version
    try {
      const res = await api<CallBoardResponse>(`/api/stores/${store}/call-board`)
      if (mine !== version || store !== storeId.value) return
      const { newlyReady, recalled } = diffCalls(previous, res)
      previous = res
      preparing.value = res.preparing
      ready.value = res.ready
      skewMs.value = Date.parse(res.serverTime) - Date.now()
      lastSuccessAt.value = Date.now()
      loadError.value = null
      const called = [...newlyReady, ...recalled]
      if (called.length > 0) {
        highlightId.value = called[0]!.id
        onCall(called)
      }
    }
    catch (err) {
      if (mine === version && previous === null) loadError.value = extractApiError(err).message
    }
    finally {
      if (mine === version) loading.value = false
    }
  }

  return { preparing, ready, loading, loadError, stale, skewMs, highlightId, now, refresh }
}
