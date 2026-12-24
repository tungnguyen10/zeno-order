<script setup lang="ts">
import { STATUS_LABELS } from '#shared/order-flow'
import { shortOrderNumber } from '#shared/order-number'
import type { KitchenDisplayOrder } from '#shared/types/displays'
import { orderPlaceLabel } from '~/utils/order-view'

defineProps<{ order: KitchenDisplayOrder }>()
</script>

<template>
  <article :data-testid="`tv-done-${order.id}`" class="flex flex-col gap-[0.3vw] rounded-xl bg-neutral-900 p-[0.8vw] ring-1 ring-emerald-500/40">
    <span class="flex items-baseline justify-between gap-2">
      <span class="font-mono text-[clamp(2.25rem,3.4vw,5.5rem)] font-bold leading-none text-emerald-300">{{ shortOrderNumber(order.dailyNumber) }}</span>
      <span v-if="order.status !== 'READY'" class="whitespace-nowrap text-[clamp(0.95rem,1.1vw,1.8rem)] font-semibold text-indigo-300">{{ STATUS_LABELS[order.status] }}</span>
    </span>
    <span class="text-[clamp(1rem,1.2vw,2rem)] font-semibold text-neutral-300">{{ orderPlaceLabel(order) }}</span>
  </article>
</template>
