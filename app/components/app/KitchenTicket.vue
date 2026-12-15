<script setup lang="ts">
import type { OrderStatus } from '#shared/enums'
import { shortOrderNumber } from '#shared/order-number'
import type { BoardOrder } from '#shared/types/orders'
import { kitchenActions, waitLabel, waitLevel, type WaitLevel } from '~/utils/kitchen'
import { orderPlaceLabel } from '~/utils/order-view'

const props = defineProps<{ order: BoardOrder, busy?: boolean, now: number }>()
const emit = defineEmits<{ advance: [status: OrderStatus] }>()

const level = computed(() => waitLevel(props.order.createdAt, props.now))
const actions = computed(() => kitchenActions(props.order))
const where = computed(() => orderPlaceLabel(props.order))
const callNumber = computed(() => shortOrderNumber(props.order.dailyNumber))

const BAR: Record<WaitLevel, string> = { ok: 'bg-success', warn: 'bg-warning', late: 'bg-error' }
const BADGE = { ok: 'success', warn: 'warning', late: 'error' } as const
</script>

<template>
  <article :data-testid="`kitchen-ticket-${order.publicCode}`" :data-wait="level" class="relative overflow-hidden rounded-md">
    <span class="absolute inset-y-0 left-0 z-10 w-1.5" :class="BAR[level]" aria-hidden="true" />
    <ZCard variant="flat" padding="md">
      <div class="flex flex-col gap-3 pl-2">
        <header class="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <span class="font-mono text-3xl font-semibold text-default @min-[420px]:text-4xl" data-testid="ticket-number">{{ callNumber }}</span>
          <span class="flex flex-wrap items-center gap-2">
            <ZBadge v-if="order.status === 'PREPARING'" class="whitespace-nowrap" status="info" size="sm">Đang làm</ZBadge>
            <ZBadge class="whitespace-nowrap" :status="BADGE[level]" size="sm" icon="i-lucide-clock">{{ waitLabel(order.createdAt, now) }}</ZBadge>
          </span>
        </header>

        <p class="text-base font-medium text-default @min-[420px]:text-lg">{{ where }}</p>
        <AppOrderFlags :flags="order.flags" />

        <ul class="flex flex-col gap-2" :aria-label="`Món của đơn ${callNumber}`">
          <li v-for="item in order.items" :key="item.id" class="text-lg text-default @min-[420px]:text-xl">
            <span class="font-semibold">{{ item.qty }}×</span> {{ item.name }}
            <span v-if="item.options.length" class="block text-sm text-muted @min-[420px]:text-base">{{ item.options.join(', ') }}</span>
            <span v-if="item.note" class="block text-sm font-medium text-amber-800 @min-[420px]:text-base dark:text-amber-200">Ghi chú: {{ item.note }}</span>
          </li>
        </ul>

        <p v-if="order.notes" class="rounded-md bg-amber-100 px-3 py-2 text-base font-medium text-amber-900 @min-[420px]:text-lg dark:bg-amber-400/15 dark:text-amber-100">
          Ghi chú đơn: {{ order.notes }}
        </p>

        <div v-if="actions.length" class="flex flex-col gap-2">
          <ZButton
            v-for="action in actions"
            :key="action.nextStatus"
            :variant="action.primary ? 'primary' : 'secondary'"
            size="lg"
            block
            :loading="busy && action.primary"
            :disabled="busy"
            @click="emit('advance', action.nextStatus)"
          >
            {{ action.label }}
          </ZButton>
        </div>
      </div>
    </ZCard>
  </article>
</template>
