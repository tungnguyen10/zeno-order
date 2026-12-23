<script setup lang="ts">
import type { KitchenItemTotal } from '~/utils/kitchen'

const props = defineProps<{ items: KitchenItemTotal[] }>()

// Dải phía trên các cột, theo bề ngang khung chứa (container query): điện thoại một hàng cuộn ngang để phiếu lên sát
// đầu màn; rộng hơn thì xuống dòng nhưng chỉ hiện các món nhiều nhất, còn lại bấm xem thêm (danh sách đã xếp theo số phần).
const PREVIEW = 8
const expanded = ref(false)
const total = computed(() => props.items.reduce((sum, item) => sum + item.qty, 0))
const more = computed(() => Math.max(0, props.items.length - PREVIEW))
</script>

<template>
  <section aria-labelledby="kitchen-summary-title" class="flex flex-col gap-2 rounded-md bg-(--zeno-surface) p-3 shadow-raised-sm ring-1 ring-default @min-[880px]:flex-row @min-[880px]:items-start @min-[880px]:gap-3 dark:shadow-none">
    <div class="flex shrink-0 items-baseline gap-2 @min-[880px]:min-h-10 @min-[880px]:items-center">
      <h2 id="kitchen-summary-title" class="text-h3 text-default">Cần làm</h2>
      <span class="whitespace-nowrap text-sm text-muted">{{ total }} phần</span>
    </div>
    <ul class="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 @min-[500px]:flex-wrap @min-[500px]:overflow-visible @min-[500px]:pb-0" aria-label="Tổng món cần làm">
      <li
        v-for="(item, index) in items"
        :key="item.key"
        class="flex min-h-10 shrink-0 items-center gap-2 whitespace-nowrap rounded-full bg-(--zeno-surface-inset) px-3.5 py-1.5 text-base text-default"
        :class="index >= PREVIEW && !expanded ? '@min-[500px]:hidden' : ''"
      >
        <span class="font-mono text-lg font-semibold">{{ item.qty }}×</span>
        <span>
          {{ item.name }}
          <span v-if="item.options.length" class="text-sm text-muted">· {{ item.options.join(', ') }}</span>
        </span>
      </li>
      <li v-if="more > 0" class="hidden @min-[500px]:flex">
        <ZButton variant="ghost" size="sm" :aria-expanded="expanded" @click="expanded = !expanded">
          {{ expanded ? 'Thu gọn' : `Xem thêm ${more} món` }}
        </ZButton>
      </li>
    </ul>
  </section>
</template>
