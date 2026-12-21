<script setup lang="ts">
import { formatVnd } from '#shared/money'
import type { PublicProduct } from '#shared/types/catalog'

const props = withDefaults(defineProps<{
  product: PublicProduct
  canOrder: boolean
  /** Số phần của món này đang có trong giỏ (mọi tuỳ chọn cộng lại). */
  inCart?: number
}>(), { inCart: 0 })
defineEmits<{ add: [product: PublicProduct], decrement: [product: PublicProduct] }>()

// Món không có tuỳ chọn: thêm rồi thì nút + thành bộ − 2 + ngay trên thẻ, khỏi phải mở giỏ để sửa số lượng.
const showStepper = computed(() => props.inCart > 0 && props.product.optionGroups.length === 0 && props.product.isAvailable)
</script>

<template>
  <li
    class="flex items-center gap-3 rounded-md bg-(--zeno-surface) p-3 ring-default"
    :class="[{ 'opacity-60': !product.isAvailable }, inCart > 0 ? 'ring-2 ring-primary' : 'ring-1']"
    :data-in-cart="inCart > 0 ? inCart : undefined"
  >
    <img v-if="product.imageUrl" :src="product.imageUrl" alt="" width="80" height="80" loading="lazy" class="size-20 shrink-0 rounded-md bg-(--zeno-surface-inset) object-cover">
    <div class="min-w-0 flex-1">
      <p class="break-words font-medium text-default">{{ product.name }}</p>
      <p v-if="product.description" class="line-clamp-2 text-sm text-muted">{{ product.description }}</p>
      <p class="mt-1 flex flex-wrap items-center gap-2 font-mono text-sm text-default">
        {{ formatVnd(product.basePriceVnd) }}
        <ZBadge v-if="!product.isAvailable" status="neutral" size="sm">Hết hàng</ZBadge>
        <ZBadge v-else-if="inCart > 0 && !showStepper" status="neutral" size="sm" icon="i-lucide-check" class="font-sans" data-testid="in-cart-badge">{{ inCart }} trong giỏ</ZBadge>
        <span v-else-if="product.optionGroups.length > 0" class="font-sans text-[13px] text-muted">Tuỳ chọn</span>
      </p>
    </div>
    <div v-if="showStepper" class="flex shrink-0 items-center gap-1 rounded-full bg-(--zeno-surface-inset) p-0.5">
      <ZButton variant="secondary" square icon="i-lucide-minus" class="rounded-full" :aria-label="`Bớt 1 ${product.name}`" @click="$emit('decrement', product)" />
      <span class="w-7 text-center font-mono text-base font-semibold text-default" aria-live="polite" :aria-label="`${inCart} ${product.name} trong giỏ`">{{ inCart }}</span>
      <ZButton square icon="i-lucide-plus" class="rounded-full" :aria-label="`Thêm ${product.name}`" :disabled="!canOrder" @click="$emit('add', product)" />
    </div>
    <ZButton v-else square icon="i-lucide-plus" :aria-label="`Thêm ${product.name}`" :disabled="!product.isAvailable || !canOrder" @click="$emit('add', product)" />
  </li>
</template>
