<script setup lang="ts">
import { formatVnd } from '#shared/money'
import { TAB_LABELS } from '#shared/order-flow'
import type { BoardOrder } from '#shared/types/orders'
import { detectNewOrderIds, sortAwaiting } from '~/utils/order-board'

definePageMeta({ layout: 'owner', middleware: ['auth', 'has-store'] })

const config = useRuntimeConfig()
const { activeStore } = useActiveStore()
const storeId = computed(() => activeStore.value?.id ?? null)
const role = computed(() => activeStore.value?.role ?? 'STAFF')
const viewPath = computed(() => activeStore.value ? `/s/${activeStore.value.slug}` : '')
const publicUrl = computed(() => (activeStore.value ? `${config.public.appBaseUrl}/s/${activeStore.value.slug}` : ''))

const board = useOrderBoard(storeId)
const { tab, orders, counts, nextCursor, loading, loadingMore, loadError, stale, busyIds, canConfirmTransfers } = board
const { soundOn, toggleSound } = useOrderAlerts(board.newOrderIds, storeId, computed(() => board.lastUpdated.value !== null))

// Auto-print newly arrived orders when enabled, mirroring the sound-alert detection (no print on first load).
const printer = usePrinter()
let printSeen: Set<string> | null = null
watch(storeId, () => { printSeen = null })
watch([board.newOrderIds, computed(() => board.lastUpdated.value !== null)], ([ids, loaded]) => {
  if (!loaded) return
  const fresh = detectNewOrderIds(printSeen, ids)
  printSeen = new Set(ids)
  if (!printer.autoPrint.value || fresh.length === 0) return
  const byId = new Map(orders.value.map(order => [order.id, order]))
  for (const id of fresh) {
    const order = byId.get(id)
    if (order) void printer.print(order)
  }
})

const now = ref(Date.now())
useVisiblePolling(() => board.refresh(), { intervalMs: 5000 })
useVisiblePolling(() => {
  now.value = Date.now()
}, { intervalMs: 30_000 })
watch([storeId, tab], () => void board.reload(), { immediate: true })

const visibleOrders = computed(() => tab.value === 'awaiting_payment' ? sortAwaiting(orders.value, now.value) : orders.value)

const confirming = shallowRef<BoardOrder | null>(null)
const confirmDescription = computed(() => {
  const order = confirming.value
  if (!order) return ''
  const code = order.transfer?.paymentCode ? `, nội dung ${order.transfer.paymentCode}` : ''
  return `Đã thấy ${formatVnd(order.totalVnd)}${code} trong app ngân hàng?`
})
function confirmReceived() {
  const order = confirming.value
  confirming.value = null
  if (order) void board.confirmTransfer(order)
}

useHead(() => ({ title: counts.value.new > 0 ? `(${counts.value.new}) Đơn hàng` : 'Đơn hàng' }))

const detailId = ref<string | null>(null)
watch(storeId, () => {
  detailId.value = null
  confirming.value = null
})
const nothingAtAll = computed(() => Object.values(counts.value).every(count => count === 0) && orders.value.length === 0)
const EMPTY: Record<string, string> = {
  new: 'Chưa có đơn mới',
  doing: 'Không có đơn đang làm',
  ready: 'Không có đơn sẵn sàng',
  other: 'Chưa có đơn hoàn tất hoặc đã hủy',
  awaiting_payment: 'Không có đơn chờ thanh toán',
}
</script>

<template>
  <div class="flex flex-col gap-4">
    <AppPageHeader title="Đơn hàng" description="Theo dõi và xử lý đơn của quán.">
      <template #actions>
        <AppPushToggle />
        <AppPrinterControl />
        <ZButton
          variant="ghost"
          :icon="soundOn ? 'i-lucide-bell' : 'i-lucide-bell-off'"
          :aria-label="soundOn ? 'Tắt âm báo đơn mới' : 'Bật âm báo đơn mới'"
          @click="toggleSound()"
        >
          {{ soundOn ? 'Âm báo bật' : 'Âm báo tắt' }}
        </ZButton>
      </template>
    </AppPageHeader>

    <AppStoreStatusAlert />

    <AppBoardTabs v-model="tab" :counts="counts" />

    <ZAlert v-if="stale" color="warning" title="Không cập nhật được, đang thử lại…" />

    <div v-if="loading" class="flex flex-col gap-3" aria-busy="true" aria-label="Đang tải đơn">
      <USkeleton v-for="i in 3" :key="i" class="h-44 w-full rounded-md" />
    </div>

    <ZAlert v-else-if="loadError" color="error" title="Không tải được danh sách đơn" :description="loadError">
      <template #actions>
        <ZButton variant="secondary" size="sm" icon="i-lucide-refresh-cw" @click="board.reload()">
          Thử lại
        </ZButton>
      </template>
    </ZAlert>

    <template v-else-if="orders.length">
      <ul class="flex flex-col gap-3" :aria-label="TAB_LABELS[tab]">
        <li v-for="order in visibleOrders" :key="order.id">
          <AppOrderCard
            :order="order"
            :now="now"
            :busy="busyIds.has(order.id)"
            :can-confirm="canConfirmTransfers"
            @advance="status => board.advance(order, status)"
            @mark-paid="board.markPaid(order)"
            @confirm-transfer="confirming = order"
            @open="detailId = order.id"
          />
        </li>
      </ul>
      <ZButton v-if="nextCursor" variant="secondary" block :loading="loadingMore" @click="board.loadMore()">
        Xem thêm
      </ZButton>
    </template>

    <ZCard v-else variant="raised" padding="lg">
      <AppEmptyState
        icon="i-lucide-receipt"
        :title="nothingAtAll && tab === 'new' ? 'Chưa có đơn hàng nào' : EMPTY[tab]!"
        :description="nothingAtAll && tab === 'new' ? 'Chia sẻ link đặt món để khách bắt đầu gọi món. Đơn mới sẽ hiện ở đây.' : 'Danh sách tự cập nhật mỗi vài giây.'"
      >
        <template v-if="nothingAtAll && tab === 'new'" #actions>
          <AppCopyField v-if="publicUrl" :value="publicUrl" label="Link đặt món" />
          <ZButton v-if="viewPath" variant="secondary" block icon="i-lucide-external-link" :to="viewPath" target="_blank">
            Xem trang khách
          </ZButton>
        </template>
      </AppEmptyState>
    </ZCard>

    <ZSheet
      :open="confirming !== null"
      title="Xác nhận đã nhận tiền?"
      :description="confirmDescription"
      @update:open="value => { if (!value) confirming = null }"
    >
      <p class="text-sm text-muted">Đơn sẽ chuyển sang bếp ngay sau khi xác nhận.</p>
      <template #footer>
        <div class="flex gap-2">
          <ZButton variant="secondary" block @click="confirming = null">Chưa thấy</ZButton>
          <ZButton block icon="i-lucide-badge-check" @click="confirmReceived">Đã nhận tiền</ZButton>
        </div>
      </template>
    </ZSheet>

    <AppOrderDetailSlideover
      v-if="storeId"
      :store-id="storeId"
      :order-id="detailId"
      :role="role"
      @close="detailId = null"
      @changed="board.refresh(true)"
    />
  </div>
</template>
