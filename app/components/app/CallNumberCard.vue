<script setup lang="ts">
import { readyWaitLabel, readyWaitLevel, readyWaitMinutes } from '~/utils/call-board'
import { shortOrderNumber } from '#shared/order-number'
import type { CallItem } from '#shared/types/orders'

// Thẻ chỉ để xem (màn hình quay ra phía khách): không có nút, không chạm được.
const props = defineProps<{ item: CallItem, kind: 'preparing' | 'ready', nowMs: number, highlight?: boolean }>()

const number = computed(() => shortOrderNumber(props.item.dailyNumber))
const minutes = computed(() => readyWaitMinutes(props.item.readyAt, props.nowMs))
const late = computed(() => props.kind === 'ready' && readyWaitLevel(minutes.value) === 'late')
</script>

<template>
  <article
    class="flex flex-col items-center justify-center gap-1 rounded-lg px-3 py-4 text-center ring-2"
    :class="[
      kind === 'preparing' ? 'bg-(--zeno-surface-inset) ring-transparent' : late ? 'bg-amber-50 ring-amber-500 dark:bg-amber-400/10' : 'bg-emerald-50 ring-emerald-500 dark:bg-emerald-400/10',
      highlight ? 'animate-pulse motion-reduce:animate-none' : '',
    ]"
    :data-testid="`call-${kind}-${number}`"
    :data-late="late || undefined"
  >
    <span
      class="font-mono font-bold leading-none text-default"
      :class="kind === 'ready' ? 'text-5xl @min-[400px]:text-6xl @min-[720px]:text-7xl' : 'text-4xl @min-[720px]:text-5xl'"
    >{{ number }}</span>
    <span v-if="kind === 'ready' && late" class="flex items-center gap-1 text-sm font-semibold text-amber-800 dark:text-amber-200">
      <UIcon name="i-lucide-clock-alert" class="size-4" aria-hidden="true" />
      Chờ lâu · {{ readyWaitLabel(minutes) }}
    </span>
    <span v-else-if="kind === 'ready'" class="text-sm text-muted">{{ readyWaitLabel(minutes) }}</span>
  </article>
</template>
