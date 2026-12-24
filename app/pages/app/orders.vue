<script setup lang="ts">
import { TAB_LABELS } from '#shared/order-flow'

definePageMeta({ layout: 'owner', middleware: ['auth', 'has-store'] })

const config = useRuntimeConfig()
const { activeStore } = useActiveStore()
const storeId = computed(() => activeStore.value?.id ?? null)
const role = computed(() => activeStore.value?.role ?? 'STAFF')
const viewPath = computed(() => activeStore.value ? `/s/${activeStore.value.slug}` : '')
const publicUrl = computed(() => (activeStore.value ? `${config.public.appBaseUrl}/s/${activeStore.value.slug}` : ''))

const board = useOrderBoard(storeId)
const search = useOrderSearch(storeId)
const { tab, orders, counts, nextCursor, loading, loadingMore, loadError, stale, busyIds } = board
const { soundOn, toggleSound } = useOrderAlerts(board.newOrderIds, storeId, computed(() => board.lastUpdated.value !== null), board.guestCancels, board.tableRequests)

// Tự in phiếu bếp (đơn mới) và tem ly (đơn vừa bắt đầu làm, hoặc đi thẳng sang xong), dù đang mở tab nào: đơn không có trong tab thì tải theo ID.
useAutoPrint(storeId, {
  newIds: board.newOrderIds,
  preparingIds: board.preparingOrderIds,
  readyIds: board.readyOrderIds,
  loaded: computed(() => board.lastUpdated.value !== null),
  find: id => orders.value.find(order => order.id === id),
})

const now = ref(Date.now())
useVisiblePolling(() => board.refresh(), { intervalMs: 5000 })
useVisiblePolling(() => {
  now.value = Date.now()
}, { intervalMs: 30_000 })
watch([storeId, tab], () => void board.reload(), { immediate: true })

useHead(() => ({ title: counts.value.new > 0 ? `(${counts.value.new}) Đơn hàng` : 'Đơn hàng' }))

const detailId = ref<string | null>(null)
// Phiếu thu cả bàn: mở từ yêu cầu "xin thanh toán" hoặc từ chi tiết một đơn tại bàn (theo một đơn bất kỳ của bàn).
const billOrderId = ref<string | null>(null)
watch(storeId, () => {
  detailId.value = null
  billOrderId.value = null
})
function openTableBill(orderId: string) {
  detailId.value = null
  billOrderId.value = orderId
}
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
        <ZButton variant="secondary" icon="i-lucide-chef-hat" to="/app/kitchen">
          Màn hình bếp
        </ZButton>
        <ZButton variant="secondary" icon="i-lucide-megaphone" to="/app/call">
          Màn hình gọi số
        </ZButton>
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

    <ZInput
      v-model="search.query.value"
      type="search"
      icon="i-lucide-search"
      inputmode="search"
      enterkeyhint="search"
      aria-label="Tìm đơn theo số đơn, số gọi, SĐT hoặc tên khách"
      placeholder="Tìm số đơn, SĐT hoặc tên khách"
    />

    <section v-if="search.active.value" class="flex flex-col gap-3" aria-label="Kết quả tìm kiếm" aria-live="polite">
      <p v-if="search.tooShort.value" class="text-sm text-muted">
        Nhập số đơn (261214-0042), số gọi (0042), SĐT (ít nhất 4 số cuối) hoặc tên (từ 2 ký tự).
      </p>
      <div v-else-if="search.loading.value" class="flex flex-col gap-2" aria-busy="true" aria-label="Đang tìm">
        <USkeleton v-for="i in 3" :key="i" class="h-20 w-full rounded-md" />
      </div>
      <ZAlert v-else-if="search.error.value" color="error" title="Không tìm được" :description="search.error.value">
        <template #actions>
          <ZButton variant="secondary" size="sm" icon="i-lucide-refresh-cw" @click="search.refresh()">
            Thử lại
          </ZButton>
        </template>
      </ZAlert>
      <ul v-else-if="search.results.value.length" class="flex flex-col gap-2" data-testid="search-results">
        <li v-for="order in search.results.value" :key="order.id">
          <AppOrderSearchResult :order="order" @open="detailId = order.id" />
        </li>
      </ul>
      <ZCard v-else variant="raised" padding="lg">
        <AppEmptyState icon="i-lucide-search-x" title="Không tìm thấy đơn nào" description="Thử số đơn đầy đủ, SĐT hoặc một phần tên khách." />
      </ZCard>
      <ZButton variant="ghost" block icon="i-lucide-x" @click="search.clear()">
        Xóa tìm kiếm, về danh sách đơn
      </ZButton>
    </section>

    <template v-else>
      <AppTableRequests :requests="board.tableRequests.value" :now="now" @resolve="board.resolveRequest" @collect="request => openTableBill(request.orderId)" />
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
          <li v-for="order in orders" :key="order.id">
            <AppOrderCard
              :order="order"
              :now="now"
              :busy="busyIds.has(order.id)"
            :call-locked="board.callLocked.value.has(order.id)"
              @advance="(status, collectCash) => board.advance(order, status, { collectCash })"
              @mark-paid="board.markPaid(order)"
              @open="detailId = order.id"
            @call="board.call(order)"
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
    </template>

    <AppOrderDetailSlideover
      v-if="storeId"
      :store-id="storeId"
      :order-id="detailId"
      :role="role"
      @close="detailId = null"
      @changed="board.refresh(true); search.refresh()"
      @collect-table="openTableBill"
    />
    <AppTableBillSheet :store-id="storeId" :order-id="billOrderId" @close="billOrderId = null" @paid="board.refresh(true); search.refresh()" />
  </div>
</template>
