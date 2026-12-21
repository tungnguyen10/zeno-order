<script setup lang="ts" generic="T extends { id: string }">
import { KITCHEN_LANE_LABELS, type KitchenLane } from '~/utils/kitchen'
import { columnsFor, paginateColumns } from '~/utils/tv-pages'

const props = defineProps<{
  lane: KitchenLane
  items: T[]
  /** Bề ngang tối thiểu của một cột con (px): cột rộng thì xếp hai, ba phiếu một hàng. */
  minColumnWidth: number
  /** Mỗi lần tăng là một lần tự lật sang trang kế tiếp (trang cuối quay về trang đầu). */
  flip: number
  emptyText: string
}>()
defineSlots<{ item: (props: { item: T }) => unknown }>()

// TV không cuộn được: phiếu được đo ở một lớp ẩn có đúng bề ngang cột con, rồi xếp thành trang vừa khung.
const GAP = 16
const TONE: Record<KitchenLane, { border: string, dot: string }> = {
  waiting: { border: 'border-t-slate-400', dot: 'bg-slate-400' },
  doing: { border: 'border-t-indigo-400', dot: 'bg-indigo-400' },
  done: { border: 'border-t-emerald-400', dot: 'bg-emerald-400' },
}

const body = ref<HTMLElement | null>(null)
const size = reactive({ width: 0, height: 0 })
const heights = ref<number[]>([])
const columns = computed(() => columnsFor(size.width, props.minColumnWidth, GAP))
const columnWidth = computed(() => Math.max(0, (size.width - GAP * (columns.value - 1)) / columns.value))
const pages = computed(() => {
  const measured = heights.value.length === props.items.length ? heights.value : props.items.map(() => 0)
  return paginateColumns(measured, columns.value, size.height, GAP)
})
const page = ref(0)
const visible = computed(() => (pages.value[page.value] ?? pages.value[0]!).map(column => column.map(index => props.items[index]!)))
// Mỗi phiếu chỉ vẽ một lần: phiếu của trang khác nằm trong ô ẩn cùng bề ngang cột con, để vẫn đo được chiều cao.
const offPage = computed(() => {
  const shown = new Set(visible.value.flat().map(item => item.id))
  return props.items.filter(item => !shown.has(item.id))
})

watch(() => props.flip, () => {
  page.value = pages.value.length > 1 ? (page.value + 1) % pages.value.length : 0
})
watch(pages, (next) => {
  if (page.value >= next.length) page.value = 0
})

function measureAll() {
  if (!body.value) return
  size.width = body.value.clientWidth
  size.height = body.value.clientHeight
  const byId = new Map<string, number>()
  for (const el of body.value.querySelectorAll<HTMLElement>('[data-measure-id]')) byId.set(el.dataset.measureId!, el.offsetHeight)
  heights.value = props.items.map(item => byId.get(item.id) ?? 0)
}

let observer: ResizeObserver | undefined
onMounted(() => {
  measureAll()
  if (typeof ResizeObserver === 'undefined') return
  // Khung đổi cỡ, hoặc một phiếu đổi chiều cao (tick ly, thêm món): đo và xếp trang lại.
  observer = new ResizeObserver(() => measureAll())
  observeAll()
})
function observeAll() {
  if (!observer || !body.value) return
  observer.disconnect()
  observer.observe(body.value)
  for (const el of body.value.querySelectorAll('[data-measure-id]')) observer.observe(el)
}
watch(() => props.items, () => nextTick(() => {
  measureAll()
  observeAll()
}))
onBeforeUnmount(() => observer?.disconnect())

const title = computed(() => KITCHEN_LANE_LABELS[props.lane])
</script>

<template>
  <section
    :aria-labelledby="`tv-lane-${lane}`"
    :data-testid="`tv-lane-${lane}`"
    class="flex min-h-0 min-w-0 flex-col gap-[0.8vw] rounded-xl border-t-[6px] bg-neutral-900/60 p-[0.8vw]"
    :class="TONE[lane].border"
  >
    <header class="flex items-center justify-between gap-3">
      <h2 :id="`tv-lane-${lane}`" class="flex items-center gap-3 text-[clamp(1.5rem,1.9vw,3rem)] font-bold leading-none">
        <span class="size-[0.8vw] min-h-3 min-w-3 rounded-full" :class="TONE[lane].dot" aria-hidden="true" />
        {{ title }}
      </h2>
      <span class="flex items-center gap-3">
        <span v-if="pages.length > 1" class="text-[clamp(1rem,1.2vw,2rem)] font-semibold text-neutral-300" :data-testid="`tv-lane-${lane}-page`">Trang {{ page + 1 }}/{{ pages.length }}</span>
        <span class="min-w-[2.6vw] rounded-full bg-neutral-800 px-[0.8vw] py-[0.2vw] text-center font-mono text-[clamp(1.5rem,1.9vw,3rem)] font-bold leading-tight" :data-testid="`tv-lane-${lane}-count`">
          {{ items.length }}
        </span>
      </span>
    </header>

    <div ref="body" class="relative min-h-0 flex-1 overflow-hidden">
      <p v-if="items.length === 0" class="pt-[2vw] text-center text-[clamp(1.25rem,1.5vw,2.4rem)] text-neutral-500">
        {{ emptyText }}
      </p>
      <div v-else class="grid h-full items-start" :style="{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`, gap: `${GAP}px` }">
        <div v-for="(column, index) in visible" :key="index" class="flex min-w-0 flex-col" :style="{ gap: `${GAP}px` }">
          <div v-for="item in column" :key="item.id" :data-measure-id="item.id">
            <slot name="item" :item="item" />
          </div>
        </div>
      </div>
      <!-- Phiếu của các trang khác: không hiện, không đọc, chỉ để đo. -->
      <div v-if="offPage.length" class="pointer-events-none invisible absolute left-0 top-0 flex flex-col" :style="{ width: `${columnWidth}px` }" aria-hidden="true" inert data-tv-offpage>
        <div v-for="item in offPage" :key="item.id" :data-measure-id="item.id">
          <slot name="item" :item="item" />
        </div>
      </div>
    </div>
  </section>
</template>
