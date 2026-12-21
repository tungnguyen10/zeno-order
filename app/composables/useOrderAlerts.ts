import { shortOrderNumber } from '#shared/order-number'
import { TABLE_REQUEST_LABELS } from '#shared/table-requests'
import type { GuestCancelNotice, TableRequestNotice } from '#shared/types/orders'
import { createChime } from '~/utils/chime'
import { detectNewOrderIds } from '~/utils/order-board'

const SOUND_KEY = 'zeno:board-sound'

export function useOrderAlerts(
  newOrderIds: Ref<string[]>,
  resetKey: Ref<string | null>,
  ready: Ref<boolean> = ref(true),
  guestCancels: Ref<GuestCancelNotice[]> = ref([]),
  tableRequests: Ref<TableRequestNotice[]> = ref([]),
) {
  const toast = useToast()
  const soundOn = ref(true)
  let seen: Set<string> | null = null
  let seenCancels: Set<string> | null = null
  let seenRequests: Set<string> | null = null
  let userActive = false

  const markActive = () => {
    userActive = true
  }

  onMounted(() => {
    try { soundOn.value = localStorage.getItem(SOUND_KEY) !== 'off' }
    catch { /* Sound still works when storage is unavailable. */ }
    window.addEventListener('pointerdown', markActive, { once: true })
    window.addEventListener('keydown', markActive, { once: true })
  })
  onBeforeUnmount(() => {
    window.removeEventListener('pointerdown', markActive)
    window.removeEventListener('keydown', markActive)
    chime.close()
  })

  const chime = createChime()
  const beep = () => chime.play('new')

  function toggleSound() {
    markActive()
    soundOn.value = !soundOn.value
    try { localStorage.setItem(SOUND_KEY, soundOn.value ? 'on' : 'off') }
    catch { /* Retain the preference for this visit. */ }
    if (soundOn.value) beep()
  }

  watch(resetKey, () => {
    seen = null
    seenCancels = null
    seenRequests = null
  })

  watch([newOrderIds, ready], ([ids, loaded]) => {
    if (!loaded) return
    const fresh = detectNewOrderIds(seen, ids)
    seen = new Set(ids)
    if (fresh.length === 0) return
    toast.add({ color: 'info', icon: 'i-lucide-bell-ring', title: fresh.length === 1 ? 'Có 1 đơn mới' : `Có ${fresh.length} đơn mới` })
    if (soundOn.value && userActive) beep()
  })

  // Khách tự hủy: báo riêng, âm khác đơn mới, để bếp bỏ phiếu đã in. Lần tải đầu chỉ ghi nhận, không báo.
  watch([guestCancels, ready], ([cancels, loaded]) => {
    if (!loaded) return
    const ids = cancels.map(item => item.id)
    const fresh = new Set(detectNewOrderIds(seenCancels, ids))
    seenCancels = new Set(ids)
    if (fresh.size === 0) return
    for (const item of cancels.filter(cancel => fresh.has(cancel.id))) {
      toast.add({ color: 'warning', icon: 'i-lucide-ban', title: `Đơn ${item.dailyNumber ? shortOrderNumber(item.dailyNumber) : `#${item.publicCode}`} khách đã hủy`, description: 'Bỏ phiếu đã in, không làm món.' })
    }
    if (soundOn.value && userActive) chime.play('cancel')
  })

  // Bàn gọi nhân viên / xin thanh toán: âm riêng; danh sách vẫn nằm trên màn hình tới khi có người bấm "Xong".
  watch([tableRequests, ready], ([requests, loaded]) => {
    if (!loaded) return
    const ids = requests.map(item => item.id)
    const fresh = new Set(detectNewOrderIds(seenRequests, ids))
    seenRequests = new Set([...(seenRequests ?? []), ...ids])
    if (fresh.size === 0) return
    for (const item of requests.filter(request => fresh.has(request.id))) {
      toast.add({
        color: 'info',
        icon: item.kind === 'BILL' ? 'i-lucide-receipt' : 'i-lucide-bell-ring',
        title: `${item.tableName ?? `Đơn ${shortOrderNumber(item.dailyNumber)}`} ${TABLE_REQUEST_LABELS[item.kind]}`,
      })
    }
    if (soundOn.value && userActive) chime.play('request')
  })

  return { soundOn, toggleSound }
}
