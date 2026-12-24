<script setup lang="ts">
import { flagLabel } from '#shared/order-flags'
import { shortOrderNumber } from '#shared/order-number'
import type { KitchenDisplayOrder } from '#shared/types/displays'
import { waitLabel, waitLevel, type WaitLevel } from '~/utils/kitchen'
import { orderPlaceLabel } from '~/utils/order-view'

const props = defineProps<{ order: KitchenDisplayOrder, now: number }>()

// Phiếu cho TV, chỉ để xem từ xa (2–3 m): chữ theo bề ngang màn hình, cả dải đầu phiếu đổi màu theo thời gian chờ.
const level = computed(() => waitLevel(props.order.createdAt, props.now))
const callNumber = computed(() => shortOrderNumber(props.order.dailyNumber))
const started = computed(() => props.order.status !== 'NEW')
const STRIP: Record<WaitLevel, string> = {
  ok: 'bg-neutral-700 text-neutral-50',
  warn: 'bg-amber-400 text-neutral-950',
  late: 'bg-red-600 text-white',
}
const lineDone = (item: KitchenDisplayOrder['items'][number]) => item.cups.length > 0 && item.cups.every(cup => cup.done)
const lineProgress = (item: KitchenDisplayOrder['items'][number]) => item.cups.filter(cup => cup.done).length
</script>

<template>
  <article :data-testid="`tv-ticket-${order.id}`" :data-wait="level" class="overflow-hidden rounded-xl bg-neutral-900 ring-1 ring-neutral-700">
    <div class="flex items-center justify-between gap-3 px-[0.9vw] py-[0.35vw] text-[clamp(1rem,1.25vw,2rem)] font-bold" :class="STRIP[level]">
      <span class="flex items-center gap-2">
        <UIcon name="i-lucide-clock" class="size-[1.2em] shrink-0" aria-hidden="true" />
        {{ waitLabel(order.createdAt, now) }}
      </span>
      <span v-if="started && order.cupsTotal > 0" class="whitespace-nowrap" data-testid="tv-ticket-cups">{{ order.cupsDone }}/{{ order.cupsTotal }} ly</span>
      <span v-else-if="order.cupsTotal > 0" class="whitespace-nowrap" data-testid="tv-ticket-cups">{{ order.cupsTotal }} ly</span>
    </div>

    <div class="flex flex-col gap-[0.45vw] p-[0.8vw]">
      <div class="flex items-center justify-between gap-2">
        <span class="shrink-0 font-mono text-[clamp(2.5rem,3.4vw,5.5rem)] font-bold leading-none text-white" data-testid="tv-ticket-number">{{ callNumber }}</span>
        <!-- Không cắt chữ: nơi nhận dài ("Giao hàng · Phường 7") thì xuống dòng. -->
        <span class="min-w-0 text-right text-[clamp(1.05rem,1.25vw,2rem)] font-semibold leading-tight text-neutral-200">{{ orderPlaceLabel(order) }}</span>
      </div>
      <p v-if="order.flags?.length" class="flex flex-wrap gap-2">
        <span v-for="flag in order.flags" :key="flag.kind" class="rounded-md bg-amber-300 px-2 py-0.5 text-[clamp(0.95rem,1.1vw,1.8rem)] font-bold text-neutral-950">{{ flagLabel(flag) }}</span>
      </p>

      <ul class="flex flex-col gap-[0.3vw]" :aria-label="`Món của đơn ${callNumber}`">
        <li
          v-for="item in order.items"
          :key="item.id"
          class="text-[clamp(1.15rem,1.4vw,2.3rem)] leading-snug"
          :class="lineDone(item) ? 'text-neutral-500' : 'text-neutral-50'"
          :data-done="lineDone(item) || undefined"
        >
          <span class="flex items-start gap-2">
            <UIcon v-if="lineDone(item)" name="i-lucide-check" class="mt-[0.15em] size-[1em] shrink-0 text-emerald-400" aria-hidden="true" />
            <span :class="{ 'line-through decoration-2': lineDone(item) }">
              <span class="font-bold">{{ item.qty }}×</span> {{ item.name }}
              <span v-if="item.options.length" class="text-[0.8em] text-neutral-400"> · {{ item.options.join(', ') }}</span>
              <span v-if="started && !lineDone(item) && item.cups.length > 1 && lineProgress(item) > 0" class="whitespace-nowrap text-[0.8em] font-semibold text-indigo-300"> · xong {{ lineProgress(item) }}/{{ item.cups.length }}</span>
            </span>
          </span>
          <span v-if="item.note" class="block text-[clamp(1rem,1.15vw,1.9rem)] font-semibold text-amber-300">Ghi chú: {{ item.note }}</span>
        </li>
      </ul>

      <p v-if="order.notes" class="rounded-lg bg-amber-300 px-[0.7vw] py-[0.4vw] text-[clamp(1.05rem,1.3vw,2.1rem)] font-bold text-neutral-950">
        Ghi chú đơn: {{ order.notes }}
      </p>
    </div>
  </article>
</template>
