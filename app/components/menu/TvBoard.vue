<script setup lang="ts">
import type { PublicMenu } from '#shared/types/catalog'
import type { DisplayTableOrder } from '#shared/types/displays'
import { shortOrderNumber } from '#shared/order-number'
import { formatVnClock } from '#shared/vn-date'
import { boardCategories, shortVnd, tableOrderLabel } from '~/utils/menu-board'
import { qrDataUrl } from '~/utils/qr'
import { TV_PAGE_MS } from '~/utils/tv-pages'

// TV bảng món treo trong quán: khách đứng xa đọc thực đơn, xem đơn của bàn mình tới đâu, và quét mã để xem menu trên
// điện thoại. Chỉ để xem, không có nút bấm. Không bao giờ có tên, SĐT hay món của từng bàn.
const props = defineProps<{
  storeName: string
  menu: PublicMenu | null
  tables: DisplayTableOrder[]
  /** Link thực đơn của quán (không gắn bàn) cho mã QR. */
  menuUrl: string
  isAcceptingOrders: boolean
  pausedUntil: string | null
  stale: boolean
  now: number
}>()

const categories = computed(() => (props.menu ? boardCategories(props.menu) : []))
const clock = computed(() => formatVnClock(new Date(props.now)))
const closedNote = computed(() => {
  if (!props.isAcceptingOrders) return 'Quán đang tạm nghỉ nhận đơn'
  if (props.pausedUntil && Date.parse(props.pausedUntil) > props.now) return `Tạm ngưng nhận đơn đến ${formatVnClock(new Date(props.pausedUntil))}`
  return null
})

// Thực đơn dài hơn màn hình thì tự lật trang, 8 giây một trang như TV bếp.
const flip = ref(0)
const paging = ref({ page: 0, pages: 1 })
let flipTimer: ReturnType<typeof setInterval> | undefined
onMounted(() => {
  flipTimer = setInterval(() => flip.value++, TV_PAGE_MS)
})
onBeforeUnmount(() => clearInterval(flipTimer))
const minCardWidth = ref(420)
onMounted(() => {
  minCardWidth.value = Math.max(320, Math.round(window.innerWidth * 0.22))
})

const qr = ref<string | null>(null)
watch(() => props.menuUrl, async (url) => {
  qr.value = url ? await qrDataUrl(url, 360).catch(() => null) : null
}, { immediate: true })

const TONE: Record<DisplayTableOrder['status'], string> = {
  NEW: 'bg-white/5 text-[#f2e6da]',
  PREPARING: 'bg-indigo-950/80 text-indigo-200',
  READY: 'bg-emerald-950/80 text-emerald-300',
  DELIVERING: 'bg-emerald-950/80 text-emerald-300',
}
</script>

<template>
  <div class="flex h-dvh flex-col gap-[1.2vw] overflow-hidden bg-[#1c1411] p-[2.2vw] text-[#f7efe7]" data-testid="menu-tv">
    <header class="flex items-end justify-between gap-[2vw]">
      <div class="flex min-w-0 items-baseline gap-[1.4vw]">
        <h1 class="truncate font-display text-[clamp(2rem,3.2vw,5.5rem)] font-bold leading-none">{{ storeName }}</h1>
        <p class="hidden truncate text-[clamp(1rem,1.4vw,2.3rem)] text-[#d9c5b3] lg:block">Quét mã QR trên bàn để gọi món</p>
      </div>
      <div class="flex shrink-0 items-center gap-[1.2vw]">
        <span v-if="stale" role="status" class="rounded-full bg-red-600 px-[1vw] py-[0.3vw] text-[clamp(1rem,1.1vw,1.8rem)] font-bold text-white">Mất kết nối, đang thử lại…</span>
        <span v-if="closedNote" class="rounded-full bg-amber-400 px-[1vw] py-[0.3vw] text-[clamp(1rem,1.1vw,1.8rem)] font-bold text-neutral-950" data-testid="menu-tv-closed">{{ closedNote }}</span>
        <span v-if="paging.pages > 1" class="text-[clamp(1rem,1.2vw,2rem)] font-semibold text-[#d9c5b3]" data-testid="menu-tv-page">Trang {{ paging.page + 1 }}/{{ paging.pages }}</span>
        <time class="font-mono text-[clamp(2rem,3vw,5rem)] font-bold leading-none" data-testid="menu-tv-clock">{{ clock }}</time>
      </div>
    </header>

    <div class="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_minmax(18rem,27%)] gap-[1.2vw]">
      <section aria-label="Thực đơn" class="flex min-h-0 flex-col">
        <p v-if="!menu" class="pt-[4vw] text-center text-[clamp(1.25rem,1.6vw,2.6rem)] text-[#bfa996]" aria-busy="true">Đang tải thực đơn…</p>
        <p v-else-if="categories.length === 0" class="pt-[4vw] text-center text-[clamp(1.25rem,1.6vw,2.6rem)] text-[#bfa996]">Quán đang cập nhật thực đơn.</p>
        <AppTvPager v-else :items="categories" :min-column-width="minCardWidth" :max-columns="2" :gap="20" :flip="flip" @paging="info => paging = info">
          <template #item="{ item: category }">
            <article class="rounded-2xl bg-[#2a1f1a] p-[1.4vw]" :data-testid="`menu-tv-category-${category.id}`">
              <h2 class="flex items-center gap-[0.8vw] text-[clamp(1.4rem,1.8vw,3rem)] font-bold text-[#e8b98a]">
                <img v-if="category.imageUrl" :src="category.imageUrl" alt="" class="size-[2.2vw] min-h-8 min-w-8 rounded-full object-cover">
                {{ category.name }}
              </h2>
              <p v-if="category.extras" class="mt-[0.2vw] text-[clamp(0.95rem,1vw,1.7rem)] text-[#bfa996]">{{ category.extras }}</p>
              <ul class="mt-[0.8vw] flex flex-col gap-[0.7vw]">
                <li
                  v-for="product in category.products"
                  :key="product.id"
                  class="flex items-baseline gap-[0.8vw] text-[clamp(1.2rem,1.65vw,2.8rem)] font-semibold"
                  :class="product.available ? '' : 'text-[#8c7867]'"
                  :data-sold-out="product.available ? undefined : true"
                >
                  <span class="min-w-0" :class="{ 'line-through decoration-2': !product.available }">{{ product.name }}</span>
                  <span v-if="!product.available" class="shrink-0 rounded-md bg-white/10 px-[0.5vw] text-[0.6em] font-bold no-underline">Hết</span>
                  <span class="min-w-[1.5vw] flex-1 translate-y-[-0.2em] border-b-2 border-dotted border-[#5a463b]" aria-hidden="true" />
                  <span class="shrink-0 font-mono" :class="product.available ? 'text-[#e8b98a]' : ''">{{ shortVnd(product.priceVnd) }}</span>
                </li>
              </ul>
            </article>
          </template>
        </AppTvPager>
      </section>

      <aside class="flex min-h-0 flex-col gap-[1.2vw]">
        <section aria-labelledby="menu-tv-tables" class="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl bg-[#2a1f1a] p-[1.3vw]" data-testid="menu-tv-tables">
          <h2 id="menu-tv-tables" class="text-[clamp(1.3rem,1.6vw,2.7rem)] font-bold">Đơn của các bàn</h2>
          <p class="text-[clamp(0.95rem,1vw,1.7rem)] text-[#bfa996]">Món xong nhân viên mang ra tận bàn</p>
          <p v-if="tables.length === 0" class="pt-[2vw] text-center text-[clamp(1.05rem,1.2vw,2rem)] text-[#8c7867]">Chưa có đơn nào đang làm.</p>
          <ul v-else class="mt-[1vw] flex min-h-0 flex-col gap-[0.6vw] overflow-hidden">
            <li
              v-for="order in tables"
              :key="order.id"
              class="flex items-center gap-[1vw] rounded-xl px-[1vw] py-[0.6vw] text-[clamp(1.1rem,1.4vw,2.4rem)]"
              :class="TONE[order.status]"
              :data-testid="`menu-tv-table-${order.dailyNumber}`"
              :data-status="order.status"
            >
              <span class="shrink-0 font-bold text-[#f7efe7]">{{ order.tableName }}</span>
              <span class="shrink-0 font-mono text-[#d9c5b3]">{{ shortOrderNumber(order.dailyNumber) }}</span>
              <span class="ml-auto text-right font-bold">{{ tableOrderLabel(order) }}</span>
            </li>
          </ul>
        </section>

        <section class="flex shrink-0 items-center gap-[1.2vw] rounded-2xl bg-[#2a1f1a] p-[1.2vw]" aria-label="Xem thực đơn trên điện thoại">
          <img v-if="qr" :src="qr" alt="Mã QR thực đơn của quán" class="size-[7.5vw] min-h-24 min-w-24 shrink-0 rounded-xl bg-white p-[0.4vw]" data-testid="menu-tv-qr">
          <div class="min-w-0">
            <p class="text-[clamp(1.1rem,1.4vw,2.3rem)] font-bold">Xem thực đơn trên điện thoại</p>
            <p class="mt-[0.3vw] text-[clamp(0.95rem,1.05vw,1.8rem)] text-[#d9c5b3]">Gọi món: quét mã QR dán trên bàn, quán làm xong mang ra tận bàn.</p>
          </div>
        </section>
      </aside>
    </div>
  </div>
</template>
