import type { StoreDetail } from '#shared/types/identity'

/** Trạng thái tạm ngưng nhận đơn của quán đang chọn, và nút tạm ngưng / mở lại cho cả nhân viên. */
export function useStorePause(storeId: Ref<string | null>) {
  const api = useApi()
  const toast = useToast()
  const pausedUntil = ref<string | null>(null)
  const saving = ref(false)
  let generation = 0

  async function load() {
    const id = storeId.value
    const mine = ++generation
    if (!id) {
      pausedUntil.value = null
      return
    }
    try {
      const detail = await api<StoreDetail>(`/api/stores/${id}`)
      if (mine === generation && id === storeId.value) pausedUntil.value = detail.pausedUntil
    }
    catch {
      // Không tải được thì giữ trạng thái cũ; lần polling sau sẽ thử lại.
    }
  }

  /** `minutes` = 0 là mở lại. Trả true khi server đã nhận. */
  async function pause(minutes: 0 | 30 | 60): Promise<boolean> {
    const id = storeId.value
    if (!id || saving.value) return false
    saving.value = true
    const mine = ++generation
    try {
      const detail = await api<StoreDetail>(`/api/stores/${id}/pause`, { method: 'POST', body: { minutes } })
      if (mine === generation && id === storeId.value) pausedUntil.value = detail.pausedUntil
      toast.add({ color: 'success', title: minutes === 0 ? 'Đã mở lại nhận đơn' : `Đã tạm ngưng nhận đơn ${minutes === 30 ? '30 phút' : '1 giờ'}` })
      return true
    }
    catch (err) {
      toast.add({ color: 'error', title: extractApiError(err).message })
      return false
    }
    finally {
      saving.value = false
    }
  }

  return { pausedUntil, saving, load, pause }
}
