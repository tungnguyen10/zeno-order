<script setup lang="ts">
import { formatVnd } from '#shared/money'
import type { PublicProduct } from '#shared/types/catalog'
import { recentOrderLabel, type RecentOrder } from '~/utils/recent-orders'

const props = defineProps<{ slug: string, products?: PublicProduct[], canOrder?: boolean }>()
const emit = defineEmits<{ reordered: [] }>()

const recentOrders = useRecentOrders()
const { apply } = useReorder(() => props.slug)

const recent = computed(() => recentOrders.forStore(props.slug).value)
const top = computed(() => recent.value.slice(0, 3))
const canReorder = computed(() => (props.canOrder ?? true) && (props.products?.length ?? 0) > 0)

function reorder(order: RecentOrder) {
  if (apply(order.items, props.products ?? [])) emit('reordered')
}
</script>

<template>
  <nav v-if="top.length > 0" aria-label="Đơn gần đây" class="flex flex-col gap-2">
    <p class="text-sm font-medium text-muted">
      Đơn gần đây của bạn
    </p>
    <ul class="flex flex-col gap-2">
      <li v-for="order in top" :key="order.token" class="flex items-center gap-2">
        <NuxtLink
          :to="`/o/${order.token}`"
          class="flex min-h-11 flex-1 items-center justify-between gap-3 rounded-md bg-(--zeno-surface) px-4 py-2 ring-1 ring-default"
        >
          <span class="font-mono text-sm text-default">{{ recentOrderLabel(order) }}</span>
          <span class="ms-auto font-mono text-sm text-muted">{{ formatVnd(order.totalVnd) }}</span>
          <UIcon name="i-lucide-chevron-right" class="size-4 text-muted" />
        </NuxtLink>
        <ZButton
          v-if="canReorder && order.items.length > 0"
          variant="secondary"
          size="sm"
          icon="i-lucide-rotate-ccw"
          :aria-label="`Đặt lại đơn ${recentOrderLabel(order)}`"
          @click="reorder(order)"
        >
          Đặt lại
        </ZButton>
      </li>
    </ul>
  </nav>
</template>
