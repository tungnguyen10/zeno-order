<script setup lang="ts">
import type { KitchenItemTotal } from '~/utils/kitchen'

const props = defineProps<{ items: KitchenItemTotal[] }>()

// Theo bề ngang khung chứa (container query), không theo cửa sổ, nên chế độ toàn màn hình tự có thêm chỗ:
// hẹp (điện thoại): vài dòng đầu + nút mở rộng; vừa (tablet dọc): dải chip phía trên phiếu;
// rộng (từ 820px, tablet ngang): cột bên phải, mỗi món một dòng.
const PREVIEW = 3
const expanded = ref(false)
const total = computed(() => props.items.reduce((sum, item) => sum + item.qty, 0))
const canExpand = computed(() => props.items.length > PREVIEW)
</script>

<template>
  <ZCard variant="raised" padding="md">
    <section aria-labelledby="kitchen-summary-title" class="flex flex-col gap-2">
      <div class="flex items-baseline justify-between gap-3">
        <h2 id="kitchen-summary-title" class="text-h3 text-default">Cần làm</h2>
        <span class="text-sm text-muted">{{ total }} phần</span>
      </div>
      <ul class="flex flex-col gap-1 @min-[420px]:@max-[819px]:flex-row @min-[420px]:@max-[819px]:flex-wrap @min-[420px]:@max-[819px]:gap-2">
        <li
          v-for="(item, index) in items"
          :key="item.key"
          class="min-h-8 flex-row-reverse items-baseline justify-between gap-3 text-base text-default @min-[420px]:@max-[819px]:min-h-10 @min-[420px]:@max-[819px]:flex-row @min-[420px]:@max-[819px]:items-center @min-[420px]:@max-[819px]:justify-start @min-[420px]:@max-[819px]:gap-2 @min-[420px]:@max-[819px]:rounded-full @min-[420px]:@max-[819px]:bg-(--zeno-surface-inset) @min-[420px]:@max-[819px]:px-3.5 @min-[420px]:@max-[819px]:py-1.5"
          :class="index >= PREVIEW && !expanded ? 'hidden @min-[420px]:flex' : 'flex'"
        >
          <span class="shrink-0 font-mono text-lg font-semibold">{{ item.qty }}×</span>
          <span class="min-w-0">
            {{ item.name }}
            <span v-if="item.options.length" class="text-sm text-muted">· {{ item.options.join(', ') }}</span>
          </span>
        </li>
      </ul>
      <ZButton v-if="canExpand" class="@min-[420px]:hidden" variant="ghost" block :aria-expanded="expanded" @click="expanded = !expanded">
        {{ expanded ? 'Thu gọn' : `Xem tất cả (${items.length})` }}
      </ZButton>
    </section>
  </ZCard>
</template>
