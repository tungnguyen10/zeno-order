<script setup lang="ts">
import type { OrderStatus } from '#shared/enums'
import type { BoardOrder } from '#shared/types/orders'
import { aggregateItems, ICON_ONLY_NARROW, KITCHEN_LANE_LABELS, KITCHEN_LANES, LABEL_WIDE_ONLY, type KitchenLane } from '~/utils/kitchen'

definePageMeta({ layout: 'owner', middleware: ['auth', 'has-store'], wide: true })

const { activeStore } = useActiveStore()
const storeId = computed(() => activeStore.value?.id ?? null)

const kitchen = useKitchenQueue(storeId)
const { orders, waiting, preparing, done, busyIds, busyCups, callLocked, loading, loadError, stale, hasMore, waitingCount } = kitchen
const loaded = computed(() => kitchen.lastUpdated.value !== null)
const { soundOn, toggleSound } = useOrderAlerts(kitchen.newOrderIds, storeId, loaded, kitchen.guestCancels, kitchen.tableRequests)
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

// Ba cột theo bước làm. Khung hẹp (điện thoại) chỉ hiện một cột, chọn bằng tab; từ 500px hai cột "Chờ làm" | "Đang làm"
// với dải "Xong" phía trên; từ 880px đủ ba cột.
const lanes = computed<Record<KitchenLane, BoardOrder[]>>(() => ({ waiting: waiting.value, doing: preparing.value, done: done.value }))
const lane = ref<KitchenLane>('waiting')
const laneTabs = computed(() => KITCHEN_LANES.map(value => ({ value, label: `${KITCHEN_LANE_LABELS[value]} (${lanes.value[value].length})` })))
// Cột không được chọn chỉ ẩn khi khung hẹp (biến thể container ghi đè `flex` của cột).
const laneVisibility = (value: KitchenLane) => (lane.value === value ? '' : '@max-[499px]:hidden')
const anyOrders = computed(() => KITCHEN_LANES.some(value => lanes.value[value].length > 0))
// Mở màn: tab đầu tiên có đơn (vd. chỉ còn đơn đang làm thì mở thẳng "Đang làm").
watch(loaded, (ready) => {
  if (ready) lane.value = KITCHEN_LANES.find(value => lanes.value[value].length > 0) ?? 'waiting'
}, { once: true })

/** Bấm "Bắt đầu làm": thẻ sang cột "Đang làm", tab đi theo để tick ly tiếp (khung rộng thấy đủ cột nên không đổi gì). */
function advance(order: BoardOrder, status: OrderStatus) {
  if (status === 'PREPARING') lane.value = 'doing'
  return kitchen.advance(order, status)
}
const TICKET_GRID = 'grid gap-3 grid-cols-[repeat(auto-fill,minmax(min(100%,15rem),1fr))]'
</script>

<template>
  <div class="@container flex flex-col gap-4">
    <AppPageHeader title="Bếp" description="Đơn đi từ Chờ làm sang Đang làm rồi Xong.">
      <template #actions>
        <ZButton variant="secondary" icon="i-lucide-megaphone" to="/app/call" :class="ICON_ONLY_NARROW">
          <span :class="LABEL_WIDE_ONLY">Màn hình gọi số</span>
        </ZButton>
        <!-- TV chỉ để xem cho rõ từ xa; trên TV gõ địa chỉ ngắn /tv. Điện thoại hẹp thì ẩn để hàng nút không xuống dòng. -->
        <ZButton variant="secondary" icon="i-lucide-tv" to="/app/kitchen/tv" target="_blank" class="@max-[499px]:hidden" aria-label="Màn hình TV (mở tab mới)">
          Màn hình TV
        </ZButton>
        <ZButton variant="secondary" icon="i-lucide-ban" :class="ICON_ONLY_NARROW" @click="availabilityOpen = true">
          <span :class="LABEL_WIDE_ONLY">Hết món</span>
        </ZButton>
        <ZButton variant="secondary" icon="i-lucide-pause" :class="ICON_ONLY_NARROW" @click="pauseOpen = true">
          <span :class="LABEL_WIDE_ONLY">Tạm ngưng</span>
        </ZButton>
        <AppPrinterControl compact />
        <ZButton
          variant="ghost"
          :icon="focus.active.value ? 'i-lucide-minimize' : 'i-lucide-maximize'"
          :aria-pressed="focus.active.value"
          :class="ICON_ONLY_NARROW"
          @click="focus.toggle()"
        >
          <span :class="LABEL_WIDE_ONLY">{{ focus.active.value ? 'Thoát toàn màn hình' : 'Toàn màn hình' }}</span>
        </ZButton>
        <ZButton
          variant="ghost"
          :icon="soundOn ? 'i-lucide-bell' : 'i-lucide-bell-off'"
          :aria-label="soundOn ? 'Tắt âm báo đơn mới' : 'Bật âm báo đơn mới'"
          :class="ICON_ONLY_NARROW"
          @click="toggleSound()"
        >
          <span :class="LABEL_WIDE_ONLY">{{ soundOn ? 'Âm báo bật' : 'Âm báo tắt' }}</span>
        </ZButton>
      </template>
    </AppPageHeader>

    <AppStoreStatusAlert :paused-until="storePause.pausedUntil.value" :now="now" @resume="onPause(0)" />

    <ZAlert v-if="stale" color="warning" title="Không cập nhật được, đang thử lại…" />
    <AppTableRequests :requests="kitchen.tableRequests.value" :now="now" @resolve="kitchen.resolveRequest" />

    <div v-if="loading && !anyOrders" class="flex flex-col gap-3" aria-busy="true" aria-label="Đang tải đơn">
      <USkeleton v-for="i in 3" :key="i" class="h-44 w-full rounded-md" />
    </div>

    <ZAlert v-else-if="loadError && !anyOrders" color="error" title="Không tải được đơn của bếp" :description="loadError">
      <template #actions>
        <ZButton variant="secondary" size="sm" icon="i-lucide-refresh-cw" @click="kitchen.reload()">
          Thử lại
        </ZButton>
      </template>
    </ZAlert>

    <template v-else-if="anyOrders">
      <AppKitchenSummary v-if="totals.length" :items="totals" />

      <!-- Điện thoại: tab chọn cột, dính trên đầu khi cuộn. -->
      <div class="sticky top-0 z-20 bg-default py-1 @min-[500px]:hidden">
        <ZTabs v-model="lane" :items="laneTabs" />
      </div>

      <div class="grid items-start gap-3 @min-[500px]:grid-cols-2 @min-[880px]:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(15rem,0.7fr)]">
        <AppKitchenColumn lane="waiting" :count="waiting.length" empty-text="Chưa có đơn mới." :class="laneVisibility('waiting')">
          <ul :class="TICKET_GRID" aria-label="Đơn chờ làm">
            <li v-for="order in waiting" :key="order.id">
              <AppKitchenTicket
                :order="order"
                :now="now"
                :busy="busyIds.has(order.id)"
                :busy-cups="busyCups"
                @advance="status => advance(order, status)"
              />
            </li>
          </ul>
        </AppKitchenColumn>

        <AppKitchenColumn lane="doing" :count="preparing.length" empty-text="Chưa có đơn đang làm." :class="laneVisibility('doing')">
          <ul :class="TICKET_GRID" aria-label="Đơn đang làm">
            <li v-for="order in preparing" :key="order.id">
              <AppKitchenTicket
                :order="order"
                :now="now"
                :busy="busyIds.has(order.id)"
                :busy-cups="busyCups"
                @advance="status => advance(order, status)"
                @tick-cup="(cupNo, ticked) => kitchen.tickCup(order, cupNo, ticked)"
                @print-labels="labels.printAll(order)"
                @reprint-labels="reprintOrder = order"
              />
            </li>
          </ul>
        </AppKitchenColumn>

        <!-- Hai cột: "Xong" thành dải ngang phía trên, cuộn ngang. Ba cột: cột hẹp bên phải. -->
        <AppKitchenColumn
          lane="done"
          :count="done.length"
          empty-text="Chưa có đơn xong."
          :class="[laneVisibility('done'), '@min-[500px]:@max-[879px]:order-first @min-[500px]:@max-[879px]:col-span-2']"
        >
          <ul class="flex flex-col gap-2 @min-[500px]:@max-[879px]:flex-row @min-[500px]:@max-[879px]:overflow-x-auto @min-[500px]:@max-[879px]:pb-1" aria-label="Đơn xong, chờ giao">
            <li v-for="order in done" :key="order.id" class="@min-[500px]:@max-[879px]:w-56 @min-[500px]:@max-[879px]:shrink-0">
              <AppKitchenDoneTicket :order="order" :call-locked="callLocked.has(order.id)" @call="kitchen.call(order)" />
            </li>
          </ul>
        </AppKitchenColumn>
      </div>

      <p v-if="hasMore" class="text-center text-sm text-muted">
        Còn đơn khác chưa hiện ở đây, xem tiếp ở trang
        <NuxtLink to="/app/orders" class="font-medium text-primary underline">Đơn hàng</NuxtLink>.
      </p>
    </template>

    <ZCard v-else variant="raised" padding="lg">
      <AppEmptyState icon="i-lucide-chef-hat" title="Bếp đang trống" description="Đơn mới sẽ hiện ở đây và danh sách tự cập nhật mỗi vài giây." />
    </ZCard>

    <AppAvailabilitySheet v-model:open="availabilityOpen" :store-id="storeId" />
    <AppCupReprintSheet v-model:open="reprintOpen" :order="reprintOrder" />
    <AppPauseSheet v-model:open="pauseOpen" :paused-until="storePause.pausedUntil.value" :now="now" :saving="storePause.saving.value" @pause="onPause" />
  </div>
</template>
