<script setup lang="ts">
import type { BoardOrder } from '#shared/types/orders'
import { aggregateItems } from '~/utils/kitchen'

definePageMeta({ layout: 'owner', middleware: ['auth', 'has-store'], wide: true })

const { activeStore } = useActiveStore()
const storeId = computed(() => activeStore.value?.id ?? null)

const kitchen = useKitchenQueue(storeId)
const { orders, busyIds, busyCups, loading, loadError, stale, hasMore, waitingCount } = kitchen
const loaded = computed(() => kitchen.lastUpdated.value !== null)
const { soundOn, toggleSound } = useOrderAlerts(kitchen.newOrderIds, storeId, loaded, kitchen.guestCancels)
// Tự in phiếu bếp (đơn mới) và tem ly (đơn vừa bắt đầu làm) nếu máy này bật trong "Máy in".
useAutoPrint(storeId, {
  newIds: kitchen.newOrderIds,
  preparingIds: kitchen.preparingOrderIds,
  loaded,
  find: id => orders.value.find(order => order.id === id),
})
const labels = useCupLabelPrinting()
const reprintOrder = ref<BoardOrder | null>(null)
const reprintOpen = computed({
  get: () => reprintOrder.value !== null,
  set: (value: boolean) => {
    if (!value) reprintOrder.value = null
  },
})

const now = ref(Date.now())
useVisiblePolling(() => kitchen.refresh(), { intervalMs: 5000 })
useVisiblePolling(() => {
  now.value = Date.now()
}, { intervalMs: 30_000 })
useScreenWakeLock()
const focus = useFocusModeScope()
const storePause = useStorePause(storeId)
useVisiblePolling(() => storePause.load(), { intervalMs: 30_000 })
watch(storeId, () => void kitchen.reload(), { immediate: true })
const pauseOpen = ref(false)
async function onPause(minutes: 0 | 30 | 60) {
  if (await storePause.pause(minutes)) pauseOpen.value = false
}

useHead(() => ({ title: waitingCount.value > 0 ? `(${waitingCount.value}) Bếp` : 'Bếp' }))

const totals = computed(() => aggregateItems(orders.value))
const availabilityOpen = ref(false)
</script>

<template>
  <div class="@container flex flex-col gap-4">
    <AppPageHeader title="Bếp" description="Món cần làm, đơn chờ lâu nhất ở trên cùng.">
      <template #actions>
        <ZButton variant="secondary" icon="i-lucide-megaphone" to="/app/call">
          Màn hình gọi số
        </ZButton>
        <ZButton variant="secondary" icon="i-lucide-ban" @click="availabilityOpen = true">
          Hết món
        </ZButton>
        <ZButton variant="secondary" icon="i-lucide-pause" @click="pauseOpen = true">
          Tạm ngưng
        </ZButton>
        <AppPrinterControl />
        <ZButton
          variant="ghost"
          :icon="focus.active.value ? 'i-lucide-minimize' : 'i-lucide-maximize'"
          :aria-pressed="focus.active.value"
          @click="focus.toggle()"
        >
          {{ focus.active.value ? 'Thoát toàn màn hình' : 'Toàn màn hình' }}
        </ZButton>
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

    <AppStoreStatusAlert :paused-until="storePause.pausedUntil.value" :now="now" @resume="onPause(0)" />

    <ZAlert v-if="stale" color="warning" title="Không cập nhật được, đang thử lại…" />

    <div v-if="loading && orders.length === 0" class="flex flex-col gap-3" aria-busy="true" aria-label="Đang tải đơn">
      <USkeleton v-for="i in 3" :key="i" class="h-44 w-full rounded-md" />
    </div>

    <ZAlert v-else-if="loadError && orders.length === 0" color="error" title="Không tải được đơn của bếp" :description="loadError">
      <template #actions>
        <ZButton variant="secondary" size="sm" icon="i-lucide-refresh-cw" @click="kitchen.reload()">
          Thử lại
        </ZButton>
      </template>
    </ZAlert>

    <!-- Đủ rộng (từ 820px bề ngang khung): phiếu bên trái, "Cần làm" cố định bên phải. Hẹp hơn: "Cần làm" nằm trên phiếu. -->
    <div v-else-if="orders.length" class="flex flex-col gap-4 @min-[820px]:grid @min-[820px]:grid-cols-[minmax(0,1fr)_17rem] @min-[820px]:items-start">
      <div class="@min-[820px]:sticky @min-[820px]:top-4 @min-[820px]:col-start-2 @min-[820px]:row-start-1 @min-[820px]:max-h-[calc(100dvh-2rem)] @min-[820px]:overflow-y-auto">
        <AppKitchenSummary :items="totals" />
      </div>
      <div class="flex flex-col gap-3 @min-[820px]:col-start-1 @min-[820px]:row-start-1">
        <ul class="grid gap-3 grid-cols-[repeat(auto-fill,minmax(min(100%,16rem),1fr))]" aria-label="Đơn cần làm">
          <li v-for="order in orders" :key="order.id">
            <AppKitchenTicket
              :order="order"
              :now="now"
              :busy="busyIds.has(order.id)"
              :busy-cups="busyCups"
              @advance="status => kitchen.advance(order, status)"
              @tick-cup="(cupNo, done) => kitchen.tickCup(order, cupNo, done)"
              @print-labels="labels.printAll(order)"
              @reprint-labels="reprintOrder = order"
            />
          </li>
        </ul>
        <p v-if="hasMore" class="text-center text-sm text-muted">
          Còn đơn khác chưa hiện ở đây, xem tiếp ở trang
          <NuxtLink to="/app/orders" class="font-medium text-primary underline">Đơn hàng</NuxtLink>.
        </p>
      </div>
    </div>

    <ZCard v-else variant="raised" padding="lg">
      <AppEmptyState icon="i-lucide-chef-hat" title="Bếp đang trống" description="Đơn mới sẽ hiện ở đây và danh sách tự cập nhật mỗi vài giây." />
    </ZCard>

    <AppAvailabilitySheet v-model:open="availabilityOpen" :store-id="storeId" />
    <AppCupReprintSheet v-model:open="reprintOpen" :order="reprintOrder" />
    <AppPauseSheet v-model:open="pauseOpen" :paused-until="storePause.pausedUntil.value" :now="now" :saving="storePause.saving.value" @pause="onPause" />
  </div>
</template>
