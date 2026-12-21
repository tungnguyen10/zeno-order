<script setup lang="ts">
import { formatVnClock } from '#shared/vn-date'
import { aggregateItems } from '~/utils/kitchen'
import { TV_PAGE_MS } from '~/utils/tv-pages'

// Màn bếp cho TV: chỉ để xem cho rõ từ xa, không có nút bấm. Nhân viên thao tác trên điện thoại hoặc tablet
// (trang Bếp), TV tự cập nhật theo. Đăng nhập tài khoản nhân viên một lần trên trình duyệt TV.
definePageMeta({ layout: false, middleware: ['auth', 'has-store'] })

const { activeStore } = useActiveStore()
const storeId = computed(() => activeStore.value?.id ?? null)
const kitchen = useKitchenQueue(storeId)
const { orders, waiting, preparing, done, loading, loadError, stale } = kitchen

const now = ref(Date.now())
useVisiblePolling(() => kitchen.refresh(), { intervalMs: 5000 })
useVisiblePolling(() => {
  now.value = Date.now()
}, { intervalMs: 10_000 })
useScreenWakeLock()
const storePause = useStorePause(storeId)
useVisiblePolling(() => storePause.load(), { intervalMs: 30_000 })
watch(storeId, () => {
  void kitchen.reload()
  void storePause.load()
}, { immediate: true })

// Cột nào dài hơn màn hình thì tự lật trang, mọi cột lật cùng nhịp.
const flip = ref(0)
let flipTimer: ReturnType<typeof setInterval> | undefined
onMounted(() => {
  flipTimer = setInterval(() => flip.value++, TV_PAGE_MS)
})
onBeforeUnmount(() => clearInterval(flipTimer))

const totals = computed(() => aggregateItems(orders.value))
const anyOrders = computed(() => waiting.value.length + preparing.value.length + done.value.length > 0)
const pausedUntil = computed(() => {
  const until = storePause.pausedUntil.value
  return until && Date.parse(until) > now.value ? formatVnClock(new Date(until)) : null
})
const clock = computed(() => formatVnClock(new Date(now.value)))
// Cột con rộng ít nhất ~14% bề ngang màn: TV Full HD xếp hai phiếu một hàng trong cột "Chờ làm"/"Đang làm".
const ticketMin = ref(270)
onMounted(() => {
  ticketMin.value = Math.max(240, Math.round(window.innerWidth * 0.14))
})

useHead({ title: 'Bếp · TV' })
</script>

<template>
  <div class="flex h-dvh flex-col gap-[0.9vw] overflow-hidden bg-neutral-950 p-[1.1vw] text-neutral-50" data-testid="kitchen-tv">
    <header class="flex items-center justify-between gap-[2vw]">
      <h1 class="min-w-0 truncate text-[clamp(1.5rem,2vw,3.2rem)] font-bold">
        Bếp<span v-if="activeStore" class="font-semibold text-neutral-400"> · {{ activeStore.name }}</span>
      </h1>
      <div class="flex shrink-0 items-center gap-[1.2vw]">
        <span v-if="stale" role="status" class="rounded-full bg-red-600 px-[1vw] py-[0.3vw] text-[clamp(1rem,1.2vw,2rem)] font-bold text-white">
          Mất kết nối, đang thử lại…
        </span>
        <span v-if="pausedUntil" class="rounded-full bg-amber-400 px-[1vw] py-[0.3vw] text-[clamp(1rem,1.2vw,2rem)] font-bold text-neutral-950">
          Tạm ngưng nhận đơn đến {{ pausedUntil }}
        </span>
        <time class="font-mono text-[clamp(1.75rem,2.4vw,4rem)] font-bold leading-none" data-testid="tv-clock">{{ clock }}</time>
      </div>
    </header>

    <!-- Một dòng các món nhiều nhất; dòng không đủ chỗ thì phần còn lại ẩn đi. -->
    <section v-if="totals.length" aria-labelledby="tv-summary-title" class="flex items-center gap-[1vw]">
      <h2 id="tv-summary-title" class="shrink-0 text-[clamp(1.1rem,1.4vw,2.3rem)] font-bold text-neutral-300">Cần làm</h2>
      <ul class="flex h-[clamp(2.4rem,2.8vw,4.6rem)] flex-wrap gap-[0.6vw] overflow-hidden" aria-label="Tổng món cần làm">
        <li v-for="item in totals" :key="item.key" class="flex h-full items-center gap-2 whitespace-nowrap rounded-full bg-neutral-800 px-[0.9vw] text-[clamp(1rem,1.3vw,2.1rem)]">
          <span class="font-mono font-bold">{{ item.qty }}×</span>
          <span>{{ item.name }}<span v-if="item.options.length" class="text-neutral-400"> · {{ item.options.join(', ') }}</span></span>
        </li>
      </ul>
    </section>

    <p v-if="loading && !anyOrders" class="pt-[4vw] text-center text-[clamp(1.25rem,1.6vw,2.6rem)] text-neutral-400" aria-busy="true">
      Đang tải đơn…
    </p>
    <p v-else-if="loadError && !anyOrders" role="alert" class="pt-[4vw] text-center text-[clamp(1.25rem,1.6vw,2.6rem)] font-semibold text-red-300">
      Không tải được đơn của bếp, đang thử lại…
    </p>

    <div v-else class="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,0.8fr)] gap-[0.9vw]">
      <AppKitchenTvLane lane="waiting" :items="waiting" :min-column-width="ticketMin" :flip="flip" empty-text="Chưa có đơn mới">
        <template #item="{ item }">
          <AppKitchenTvTicket :order="item" :now="now" />
        </template>
      </AppKitchenTvLane>
      <AppKitchenTvLane lane="doing" :items="preparing" :min-column-width="ticketMin" :flip="flip" empty-text="Chưa có đơn đang làm">
        <template #item="{ item }">
          <AppKitchenTvTicket :order="item" :now="now" />
        </template>
      </AppKitchenTvLane>
      <AppKitchenTvLane lane="done" :items="done" :min-column-width="Math.round(ticketMin * 0.7)" :flip="flip" empty-text="Chưa có đơn xong">
        <template #item="{ item }">
          <AppKitchenTvDone :order="item" />
        </template>
      </AppKitchenTvLane>
    </div>
  </div>
</template>
