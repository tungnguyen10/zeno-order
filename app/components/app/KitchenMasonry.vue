<script setup lang="ts" generic="T extends { id: string }">
import { masonryColumns } from '~/utils/kitchen'

const props = withDefaults(defineProps<{
  items: T[]
  /** Bề ngang tối thiểu của một cột phiếu (px): cột của màn bếp rộng thì xếp hai, ba cột phiếu. */
  minColumnWidth?: number
  /** Ước lượng chiều cao một phiếu, để phiếu tiếp theo vào cột đang thấp nhất. */
  weight?: (item: T) => number
  label: string
}>(), { minColumnWidth: 240, weight: () => 1 })
defineSlots<{ item: (props: { item: T }) => unknown }>()

// Phiếu xếp so le theo cột dọc (không theo hàng), nên phiếu ngắn không phải chờ phiếu dài bên cạnh: hết khoảng trống.
const GAP = 12
const root = ref<HTMLElement | null>(null)
const columns = ref(1)

function measure() {
  const width = root.value?.clientWidth ?? 0
  columns.value = Math.max(1, Math.floor((width + GAP) / (props.minColumnWidth + GAP)))
}

let observer: ResizeObserver | undefined
onMounted(() => {
  measure()
  if (typeof ResizeObserver === 'undefined') return
  observer = new ResizeObserver(() => measure())
  if (root.value) observer.observe(root.value)
})
onBeforeUnmount(() => observer?.disconnect())

const stacks = computed(() => masonryColumns(props.items, columns.value, props.weight))
</script>

<template>
  <div ref="root" class="grid items-start" :style="{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`, gap: `${GAP}px` }" :data-columns="columns">
    <!-- Một danh sách cho trình đọc màn hình mỗi cột phiếu; thứ tự trong cột vẫn là chờ lâu nhất trước. -->
    <ul v-for="(stack, index) in stacks" :key="index" class="flex min-w-0 flex-col" :style="{ gap: `${GAP}px` }" :aria-label="columns > 1 ? `${label}, cột ${index + 1}` : label">
      <li v-for="item in stack" :key="item.id">
        <slot name="item" :item="item" />
      </li>
    </ul>
  </div>
</template>
