import { parseOrderQuery } from '#shared/order-number'
import type { BoardOrder, OrderSearchResponse } from '#shared/types/orders'

const DEBOUNCE_MS = 300

/**
 * Ô tìm lịch sử đơn (số đơn, số gọi, SĐT, tên). Gõ xong 300 ms mới gọi API; kết quả của lần gõ cũ về muộn bị bỏ qua.
 * `active` = ô đang có từ khóa, khi đó trang hiện kết quả thay cho danh sách tab.
 */
export function useOrderSearch(storeId: Ref<string | null>) {
  const api = useApi()
  const query = ref('')
  const results = ref<BoardOrder[]>([])
  const loading = ref(false)
  const error = ref<string | null>(null)
  const active = computed(() => query.value.trim() !== '')
  /** Từ khóa chưa đủ để tìm (ví dụ 1 ký tự, 2–3 chữ số): báo cho người dùng thay vì gọi API. */
  const tooShort = computed(() => active.value && parseOrderQuery(query.value).kind === 'empty')

  let version = 0
  let timer: ReturnType<typeof setTimeout> | undefined

  async function run(q: string, store: string, mine: number) {
    try {
      const res = await api<OrderSearchResponse>(`/api/stores/${store}/orders/search`, { query: { q } })
      if (mine === version) results.value = res.orders
    }
    catch (err) {
      if (mine === version) error.value = extractApiError(err).message
    }
    finally {
      if (mine === version) loading.value = false
    }
  }

  function schedule() {
    const mine = ++version
    clearTimeout(timer)
    error.value = null
    const q = query.value.trim()
    const store = storeId.value
    if (!q || !store || tooShort.value) {
      results.value = []
      loading.value = false
      return
    }
    loading.value = true
    timer = setTimeout(() => void run(q, store, mine), DEBOUNCE_MS)
  }

  watch([query, storeId], schedule)
  onScopeDispose(() => {
    version++
    clearTimeout(timer)
  })

  /** Tải lại sau khi một đơn trong kết quả vừa đổi trạng thái (không chờ debounce). */
  function refresh() {
    const q = query.value.trim()
    const store = storeId.value
    if (!q || !store || tooShort.value) return
    void run(q, store, ++version)
  }

  function clear() {
    query.value = ''
  }

  return { query, results, loading, error, active, tooShort, refresh, clear }
}
