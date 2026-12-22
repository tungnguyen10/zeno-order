<script setup lang="ts" generic="T extends { id: string }">
import { KITCHEN_LANE_LABELS, type KitchenLane } from '~/utils/kitchen'

const props = defineProps<{
  lane: KitchenLane
  items: T[]
  /** Bề ngang tối thiểu của một cột con (px): cột rộng thì xếp hai, ba phiếu một hàng. */
  minColumnWidth: number
  /** Mỗi lần tăng là một lần tự lật sang trang kế tiếp (trang cuối quay về trang đầu). */
  flip: number
  emptyText: string
  /** Dòng nhỏ cuối cột, ví dụ số đơn xong lâu đã thu gọn. */
  note?: string | null
}>()
defineSlots<{ item: (props: { item: T }) => unknown }>()

// TV không cuộn được: cột dài hơn màn hình thì tự lật trang (TvPager đo và xếp trang).
const TONE: Record<KitchenLane, { border: string, dot: string }> = {
  waiting: { border: 'border-t-slate-400', dot: 'bg-slate-400' },
  doing: { border: 'border-t-indigo-400', dot: 'bg-indigo-400' },
  done: { border: 'border-t-emerald-400', dot: 'bg-emerald-400' },
}
const paging = ref({ page: 0, pages: 1 })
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
        <span v-if="items.length && paging.pages > 1" class="text-[clamp(1rem,1.2vw,2rem)] font-semibold text-neutral-300" :data-testid="`tv-lane-${lane}-page`">Trang {{ paging.page + 1 }}/{{ paging.pages }}</span>
        <span class="min-w-[2.6vw] rounded-full bg-neutral-800 px-[0.8vw] py-[0.2vw] text-center font-mono text-[clamp(1.5rem,1.9vw,3rem)] font-bold leading-tight" :data-testid="`tv-lane-${lane}-count`">
          {{ items.length }}
        </span>
      </span>
    </header>

    <p v-if="items.length === 0" class="min-h-0 flex-1 pt-[2vw] text-center text-[clamp(1.25rem,1.5vw,2.4rem)] text-neutral-500">
      {{ emptyText }}
    </p>
    <AppTvPager v-else :items="items" :min-column-width="minColumnWidth" :flip="flip" @paging="info => paging = info">
      <template #item="{ item }">
        <slot name="item" :item="item" />
      </template>
    </AppTvPager>
    <p v-if="note" class="shrink-0 text-center text-[clamp(1rem,1.15vw,1.9rem)] font-semibold text-neutral-400" :data-testid="`tv-lane-${lane}-note`">{{ note }}</p>
  </section>
</template>
