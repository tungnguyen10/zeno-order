<script setup lang="ts">
import { formatDateTime, orderPlaceLabel } from '~/utils/order-view'
import { formatVnd } from '#shared/money'
import { STATUS_LABELS } from '#shared/order-flow'
import { maskPhone } from '#shared/phone'
import type { BoardOrder } from '#shared/types/orders'

const props = defineProps<{ order: BoardOrder }>()
const emit = defineEmits<{ open: [] }>()

// Danh sách chỉ hiện SĐT đã che bớt; số đầy đủ xem trong chi tiết đơn.
const who = computed(() => [props.order.customerName, maskPhone(props.order.customerPhone)].filter(Boolean).join(' · '))
</script>

<template>
  <button
    type="button"
    class="flex min-h-11 w-full flex-col gap-1 rounded-md bg-(--zeno-surface) px-4 py-3 text-left outline-none hover:bg-(--zeno-surface-hover) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
    :aria-label="`Xem chi tiết đơn ${order.orderNumber}`"
    :data-testid="`search-result-${order.orderNumber}`"
    @click="emit('open')"
  >
    <span class="flex flex-wrap items-center justify-between gap-2">
      <span class="flex min-w-0 flex-wrap items-center gap-2">
        <AppOrderNumber :value="order.orderNumber" class="min-w-0 text-base font-semibold text-default" />
        <AppCancelledBadge :by="order.cancelledBy" />
      </span>
      <span class="font-mono text-sm font-semibold text-default">{{ formatVnd(order.totalVnd) }}</span>
    </span>
    <span class="flex flex-wrap items-center justify-between gap-2 text-sm text-muted">
      <span>{{ STATUS_LABELS[order.status] }} · {{ orderPlaceLabel(order) }}</span>
      <span>{{ formatDateTime(order.createdAt) }}</span>
    </span>
    <span v-if="who" class="block text-sm text-muted">{{ who }}</span>
  </button>
</template>
