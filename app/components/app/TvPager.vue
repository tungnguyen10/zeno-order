<script setup lang="ts" generic="T extends { id: string }">
import { columnsFor, paginateColumns } from '~/utils/tv-pages'

const props = withDefaults(defineProps<{
  items: T[]
  /** Bề ngang tối thiểu của một cột con (px): khung rộng thì xếp hai, ba thẻ một hàng. */
  minColumnWidth: number
  /** Mỗi lần tăng là một lần tự lật sang trang kế tiếp (trang cuối quay về trang đầu). */
  flip: number
  gap?: number
  maxColumns?: number
}>(), { gap: 16, maxColumns: 3 })
const emit = defineEmits<{ paging: [info: { page: number, pages: number }] }>()
defineSlots<{ item: (props: { item: T }) => unknown }>()

// TV không cuộn được: thẻ được đo ở một lớp ẩn có đúng bề ngang cột con, rồi xếp thành trang vừa khung.
const body = ref<HTMLElement | null>(null)
const size = reactive({ width: 0, height: 0 })
const heights = ref<number[]>([])
const columns = computed(() => columnsFor(size.width, props.minColumnWidth, props.gap, props.maxColumns))
const columnWidth = computed(() => Math.max(0, (size.width - props.gap * (columns.value - 1)) / columns.value))
const pages = computed(() => {
  const measured = heights.value.length === props.items.length ? heights.value : props.items.map(() => 0)
  return paginateColumns(measured, columns.value, size.height, props.gap)
})
const page = ref(0)
const visible = computed(() => (pages.value[page.value] ?? pages.value[0]!).map(column => column.map(index => props.items[index]!)))
// Mỗi thẻ chỉ vẽ một lần: thẻ của trang khác nằm trong ô ẩn cùng bề ngang cột con, để vẫn đo được chiều cao.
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
watch([page, () => pages.value.length], ([current, total]) => emit('paging', { page: current, pages: total }), { immediate: true })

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
  // Khung đổi cỡ, hoặc một thẻ đổi chiều cao (tick ly, thêm món): đo và xếp trang lại.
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
</script>

<template>
  <div ref="body" class="relative min-h-0 flex-1 overflow-hidden">
    <div class="grid h-full items-start" :style="{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`, gap: `${gap}px` }">
      <div v-for="(column, index) in visible" :key="index" class="flex min-w-0 flex-col" :style="{ gap: `${gap}px` }">
        <div v-for="item in column" :key="item.id" :data-measure-id="item.id">
          <slot name="item" :item="item" />
        </div>
      </div>
    </div>
    <!-- Thẻ của các trang khác: không hiện, không đọc, chỉ để đo. -->
    <div v-if="offPage.length" class="pointer-events-none invisible absolute left-0 top-0 flex flex-col" :style="{ width: `${columnWidth}px` }" aria-hidden="true" inert data-tv-offpage>
      <div v-for="item in offPage" :key="item.id" :data-measure-id="item.id">
        <slot name="item" :item="item" />
      </div>
    </div>
  </div>
</template>
