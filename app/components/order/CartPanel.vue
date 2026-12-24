<script setup lang="ts">
import { formatVnd } from '#shared/money'
import { MAX_LINE_QUANTITY } from '#shared/pricing'

// Giỏ hàng luôn hiện bên phải trên màn rộng (iPad ngang, máy tính): khách thấy ngay món đã chọn, sửa số lượng tại chỗ.
// Nút đặt món nằm ở cuối panel (thay cho thanh giỏ nổi ở đáy màn của điện thoại), nên vẫn chỉ có một chỗ mở giỏ.
// Bàn đang ngồi đã hiện to ở đầu menu nên không nhắc lại ở đây.
const props = defineProps<{ slug: string }>()
const emit = defineEmits<{ open: [] }>()
const cart = useCart(props.slug)
</script>

<template>
  <aside class="sticky top-4 flex max-h-[calc(100dvh-2rem)] flex-col rounded-lg bg-(--zeno-surface) ring-1 ring-default" aria-label="Giỏ hàng" data-testid="cart-panel">
    <header class="flex items-baseline justify-between gap-2 border-b border-default px-4 py-3">
      <h2 class="text-lg font-semibold text-default">Giỏ hàng</h2>
      <span v-if="cart.ready.value && cart.count.value > 0" class="text-sm text-muted">{{ cart.count.value }} món</span>
    </header>
    <div v-if="!cart.ready.value || cart.count.value === 0" class="flex flex-1 flex-col items-center justify-center gap-2 px-4 py-10 text-center text-sm text-muted">
      <UIcon name="i-lucide-shopping-bag" class="size-8" />
      Chọn món bên trái để thêm vào giỏ.
    </div>
    <ul v-else class="flex-1 divide-y divide-(--ui-border) overflow-y-auto px-4">
      <li v-for="line in cart.lines.value" :key="line.lineId" class="flex flex-col gap-1.5 py-3">
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0">
            <p class="break-words font-medium text-default">{{ line.name }}</p>
            <p v-if="line.optionLabels.length" class="break-words text-sm text-muted">{{ line.optionLabels.join(' · ') }}</p>
            <p v-if="line.note" class="break-words text-sm text-muted">Ghi chú: {{ line.note }}</p>
            <p v-if="line.stale" class="text-sm font-medium text-error">Món đã thay đổi, mở giỏ để xử lý</p>
          </div>
          <p class="shrink-0 font-mono text-sm text-default">{{ formatVnd(line.unitPriceVnd * line.quantity) }}</p>
        </div>
        <div class="flex items-center gap-1">
          <ZButton variant="secondary" size="sm" square icon="i-lucide-minus" :aria-label="`Giảm số lượng ${line.name}`" @click="cart.setQuantity(line.lineId, line.quantity - 1)" />
          <span class="min-w-8 text-center font-mono text-sm" aria-live="polite">{{ line.quantity }}</span>
          <ZButton variant="secondary" size="sm" square icon="i-lucide-plus" :disabled="line.quantity >= MAX_LINE_QUANTITY" :aria-label="`Tăng số lượng ${line.name}`" @click="cart.setQuantity(line.lineId, line.quantity + 1)" />
        </div>
      </li>
    </ul>
    <footer v-if="cart.ready.value && cart.count.value > 0" class="border-t border-default p-4">
      <OrderCartBar inline :slug="slug" @open="emit('open')" />
    </footer>
  </aside>
</template>
