<script setup lang="ts">
import { KITCHEN_LANE_LABELS, type KitchenLane } from '~/utils/kitchen'

const props = defineProps<{ lane: KitchenLane, count: number, emptyText: string }>()
defineSlots<{ default?: () => unknown }>()

// Mỗi cột một màu ở viền trên, kèm tên cột và số đơn (không chỉ dựa vào màu).
const TONE: Record<KitchenLane, { border: string, dot: string }> = {
  waiting: { border: 'border-t-slate-400 dark:border-t-slate-500', dot: 'bg-slate-400 dark:bg-slate-500' },
  doing: { border: 'border-t-indigo-500 dark:border-t-indigo-400', dot: 'bg-indigo-500 dark:bg-indigo-400' },
  done: { border: 'border-t-emerald-600 dark:border-t-emerald-400', dot: 'bg-emerald-600 dark:bg-emerald-400' },
}
const title = computed(() => KITCHEN_LANE_LABELS[props.lane])
const headingId = computed(() => `kitchen-lane-${props.lane}`)
</script>

<template>
  <section
    :aria-labelledby="headingId"
    :data-testid="`kitchen-lane-${lane}`"
    class="flex min-w-0 flex-col gap-2 rounded-md border-t-4 bg-(--zeno-surface-inset) p-2"
    :class="TONE[lane].border"
  >
    <!-- Điện thoại: tab đã ghi tên và số đơn của cột, nên phần đầu cột chỉ còn cho trình đọc màn hình. -->
    <header class="flex items-center justify-between gap-2 px-1 pt-1 @max-[499px]:sr-only">
      <h2 :id="headingId" class="flex items-center gap-2 text-h3 text-default">
        <span class="size-2.5 rounded-full" :class="TONE[lane].dot" aria-hidden="true" />
        {{ title }}
      </h2>
      <span class="min-w-8 rounded-full bg-(--zeno-surface) px-2.5 py-0.5 text-center font-mono text-base font-semibold text-default" :data-testid="`kitchen-lane-${lane}-count`">
        {{ count }}
      </span>
    </header>
    <!-- Khung chứa riêng: cỡ chữ trên phiếu theo bề ngang của cột, không theo cả trang. -->
    <div class="@container">
      <p v-if="count === 0" class="px-1 py-6 text-center text-sm text-muted">
        {{ emptyText }}
      </p>
      <slot v-else />
    </div>
  </section>
</template>
