<script setup lang="ts">
import { STATUS_LABELS } from '#shared/order-flow'
import { shortOrderNumber } from '#shared/order-number'
import type { BoardOrder } from '#shared/types/orders'
import { readyWaitLabel } from '~/utils/call-board'
import { itemsLine, waitMinutes } from '~/utils/kitchen'
import { orderPlaceLabel } from '~/utils/order-view'

const props = defineProps<{ order: BoardOrder, callLocked?: boolean, now?: number }>()
const emit = defineEmits<{ call: [] }>()

const callNumber = computed(() => shortOrderNumber(props.order.dailyNumber))
// "Xong 3 phút trước": bếp biết đơn đã nằm chờ giao bao lâu (giờ xong do server trả, không có thì thôi).
const doneAgo = computed(() => (props.order.readyAt && props.now ? readyWaitLabel(waitMinutes(props.order.readyAt, props.now)) : null))
// Màn gọi số chỉ gọi đơn mang đi đang chờ khách lấy.
const canCall = computed(() => props.order.fulfillmentType === 'PICKUP' && props.order.status === 'READY')
</script>

<template>
  <article :data-testid="`kitchen-done-${order.publicCode}`" class="flex h-full flex-col gap-2 rounded-md bg-(--zeno-surface) p-3 ring-1 ring-default">
    <header class="flex flex-wrap items-center justify-between gap-2">
      <span class="font-mono text-2xl font-semibold text-default" data-testid="done-number">{{ callNumber }}</span>
      <ZBadge class="whitespace-nowrap" :status="order.status === 'READY' ? 'success' : 'info'" size="sm" icon="i-lucide-check">
        {{ STATUS_LABELS[order.status] }}
      </ZBadge>
    </header>
    <p class="text-base font-medium text-default">{{ orderPlaceLabel(order) }}</p>
    <p v-if="doneAgo" class="text-sm text-muted" data-testid="done-ago">{{ doneAgo }}</p>
    <p class="line-clamp-2 text-sm text-muted">{{ itemsLine(order) }}</p>
    <ZButton
      v-if="canCall"
      class="mt-auto"
      variant="secondary"
      icon="i-lucide-megaphone"
      block
      :disabled="callLocked"
      :aria-label="`Gọi lại số ${callNumber}`"
      @click="emit('call')"
    >
      Gọi lại số
    </ZButton>
  </article>
</template>
