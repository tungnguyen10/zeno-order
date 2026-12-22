<script setup lang="ts">
import type { OrderStatus } from '#shared/enums'
import { CUP_TICK_STATUSES } from '#shared/order-flow'
import { shortOrderNumber } from '#shared/order-number'
import type { BoardOrder } from '#shared/types/orders'
import { cupAriaLabel, cupProgressLabel, kitchenActions, waitLabel, waitLevel, type WaitLevel } from '~/utils/kitchen'
import { cupKey } from '~/utils/order-board'
import { orderPlaceLabel } from '~/utils/order-view'

const props = defineProps<{ order: BoardOrder, busy?: boolean, now: number, busyCups?: ReadonlySet<string>, compact?: boolean }>()
const emit = defineEmits<{ advance: [status: OrderStatus], tickCup: [cupNo: number, done: boolean], printLabels: [], reprintLabels: [] }>()

const level = computed(() => waitLevel(props.order.createdAt, props.now))
const actions = computed(() => kitchenActions(props.order))
const where = computed(() => orderPlaceLabel(props.order))
const callNumber = computed(() => shortOrderNumber(props.order.dailyNumber))
// Đơn ở cột "Chờ làm" chỉ hiện món, không có ô tick: bấm "Bắt đầu làm" để đơn sang cột "Đang làm" rồi mới tick từng ly,
// nên thẻ không nhảy cột giữa lúc đang tick. Đơn đã xong vẫn hiện ly (đều xong) nhưng chỉ để xem.
const showCups = computed(() => props.order.status !== 'NEW')
const tickable = computed(() => showCups.value && CUP_TICK_STATUSES.includes(props.order.status))
const cupsLabel = computed(() => (showCups.value ? cupProgressLabel(props.order) : `${props.order.cupsTotal} ly`))
const cupPending = (cupNo: number) => props.busyCups?.has(cupKey(props.order.id, cupNo)) ?? false
// Đang chờ server cho một ly: tạm khóa nút cả đơn, để "Xong cả đơn" không chạy đua với lần tick đó.
const anyCupPending = computed(() => props.order.items.some(item => item.cups.some(cup => cupPending(cup.cupNo))))

// Chạm lại ly đang chờ vẫn gửi đi: bảng đơn xếp hàng lần chạm sau cùng (tick nhầm rồi bỏ ngay không bị nuốt).
function toggle(cupNo: number, done: boolean) {
  if (!tickable.value || props.busy) return
  emit('tickCup', cupNo, !done)
}

// Cả dải đầu phiếu đổi màu theo thời gian chờ (nhìn từ xa vẫn thấy), kèm chữ "Chờ 7 phút" để không chỉ dựa vào màu.
// Mức "ổn" dùng màu trung tính: màu xanh lá dành cho cột "Xong".
const STRIP: Record<WaitLevel, string> = {
  ok: 'bg-(--zeno-surface-inset) text-default',
  warn: 'bg-amber-300 text-amber-950 dark:bg-amber-400 dark:text-neutral-950',
  late: 'bg-red-600 text-white',
}
const CUP_BASE = 'rounded-md border-2 outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed'
const CUP_DONE = 'border-emerald-600 bg-emerald-100 text-emerald-900 dark:border-emerald-400 dark:bg-emerald-400/15 dark:text-emerald-100'
const CUP_TODO = 'border-accented bg-(--zeno-surface-inset) text-default'
</script>

<template>
  <article :data-testid="`kitchen-ticket-${order.publicCode}`" :data-wait="level" :data-density="compact ? 'compact' : 'full'" class="overflow-hidden rounded-md bg-(--zeno-surface) ring-1 ring-default">
    <div class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-1.5 text-sm font-semibold @min-[420px]:text-base" :class="STRIP[level]" data-testid="ticket-strip">
      <span class="flex items-center gap-1.5 whitespace-nowrap">
        <UIcon name="i-lucide-clock" class="size-4 shrink-0" aria-hidden="true" />
        <span>{{ waitLabel(order.createdAt, now) }}</span>
      </span>
      <span v-if="order.status === 'PREPARING'" class="whitespace-nowrap">Đang làm</span>
    </div>
    <div class="flex flex-col p-3 @min-[420px]:p-4" :class="compact ? 'gap-2' : 'gap-3'">
        <header class="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <span class="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <span class="font-mono font-semibold text-default" :class="compact ? 'text-2xl @min-[420px]:text-3xl' : 'text-3xl @min-[420px]:text-4xl'" data-testid="ticket-number">{{ callNumber }}</span>
            <span v-if="order.cupsTotal > 0" class="whitespace-nowrap text-base font-medium text-muted" data-testid="ticket-cups">{{ cupsLabel }}</span>
          </span>
          <span v-if="compact" class="text-base font-medium text-default">{{ where }}</span>
        </header>

        <p v-if="!compact" class="text-base font-medium text-default @min-[420px]:text-lg">{{ where }}</p>
        <AppOrderFlags :flags="order.flags" />

        <ul class="flex flex-col" :class="compact ? 'gap-1.5' : 'gap-3'" :aria-label="`Món của đơn ${callNumber}`">
          <li v-for="item in order.items" :key="item.id" class="text-default" :class="compact ? 'text-base @min-[420px]:text-lg' : 'text-lg @min-[420px]:text-xl'">
            <!-- Dòng chỉ một ly: cả dòng là ô tick, vùng chạm lớn nhất có thể. -->
            <button
              v-if="showCups && item.cups.length === 1"
              type="button"
              role="checkbox"
              :aria-checked="item.cups[0]!.done"
              :aria-label="cupAriaLabel(order.dailyNumber, item.cups[0]!.cupNo, item.name, item.cups[0]!.done)"
              :aria-busy="cupPending(item.cups[0]!.cupNo) || undefined"
              :disabled="!tickable || busy"
              :data-testid="`cup-${item.cups[0]!.cupNo}`"
              class="flex min-h-11 w-full items-start gap-3 px-2 py-1.5 text-left"
              :class="[CUP_BASE, item.cups[0]!.done ? CUP_DONE : CUP_TODO]"
              @click="toggle(item.cups[0]!.cupNo, item.cups[0]!.done)"
            >
              <span class="mt-0.5 flex size-8 shrink-0 items-center justify-center gap-0.5 font-mono text-base font-semibold" aria-hidden="true">
                <UIcon v-if="item.cups[0]!.done" name="i-lucide-check" class="size-5" />
                <span v-else>{{ item.cups[0]!.cupNo }}</span>
              </span>
              <span class="min-w-0" :class="{ 'line-through decoration-2': item.cups[0]!.done }">
                <span class="font-semibold">{{ item.qty }}×</span> {{ item.name }}
                <span v-if="item.options.length" class="text-sm @min-[420px]:text-base" :class="[item.cups[0]!.done ? '' : 'text-muted', compact ? '' : 'block']"><template v-if="compact"> · </template>{{ item.options.join(', ') }}</span>
                <span v-if="item.note" class="block text-sm font-medium @min-[420px]:text-base" :class="item.cups[0]!.done ? '' : 'text-amber-800 dark:text-amber-200'">Ghi chú: {{ item.note }}</span>
              </span>
            </button>

            <template v-else>
              <span class="font-semibold">{{ item.qty }}×</span> {{ item.name }}
              <span v-if="item.options.length" class="text-sm text-muted @min-[420px]:text-base" :class="compact ? '' : 'block'"><template v-if="compact"> · </template>{{ item.options.join(', ') }}</span>
              <span v-if="item.note" class="block text-sm font-medium text-amber-800 @min-[420px]:text-base dark:text-amber-200">Ghi chú: {{ item.note }}</span>
              <span v-if="showCups && item.cups.length" class="mt-2 flex flex-wrap gap-2" role="group" :aria-label="`Các ly ${item.name}`">
                <button
                  v-for="cup in item.cups"
                  :key="cup.cupNo"
                  type="button"
                  role="checkbox"
                  :aria-checked="cup.done"
                  :aria-label="cupAriaLabel(order.dailyNumber, cup.cupNo, item.name, cup.done)"
                  :aria-busy="cupPending(cup.cupNo) || undefined"
                  :disabled="!tickable || busy"
                  :data-testid="`cup-${cup.cupNo}`"
                  class="inline-flex min-h-11 min-w-14 items-center justify-center gap-1 px-2 font-mono text-lg font-semibold"
                  :class="[CUP_BASE, cup.done ? CUP_DONE : CUP_TODO]"
                  @click="toggle(cup.cupNo, cup.done)"
                >
                  <UIcon v-if="cup.done" name="i-lucide-check" class="size-5" aria-hidden="true" />
                  <span :class="{ 'line-through decoration-2': cup.done }" aria-hidden="true">{{ cup.cupNo }}</span>
                </button>
              </span>
            </template>
          </li>
        </ul>

        <p v-if="order.notes" class="rounded-md bg-amber-100 px-3 py-2 text-base font-medium text-amber-900 @min-[420px]:text-lg dark:bg-amber-400/15 dark:text-amber-100">
          Ghi chú đơn: {{ order.notes }}
        </p>

        <!-- In tem nằm giữa ô tick và nút cả đơn: không gộp với ô tick (bấm ô là đánh dấu xong). -->
        <!-- Phiếu hẹp (cột bếp trên tablet): hai nút xuống hai dòng thay vì gãy chữ. -->
        <div v-if="tickable && order.cupsTotal > 0" class="grid grid-cols-[repeat(auto-fit,minmax(8.5rem,1fr))] gap-2">
          <ZButton class="whitespace-nowrap" variant="secondary" icon="i-lucide-printer" :size="compact ? 'sm' : 'md'" block @click="emit('printLabels')">
            In tem
          </ZButton>
          <ZButton class="whitespace-nowrap" variant="ghost" icon="i-lucide-rotate-ccw" :size="compact ? 'sm' : 'md'" block @click="emit('reprintLabels')">
            In lại tem
          </ZButton>
        </div>

        <div v-if="actions.length" class="flex flex-col gap-2">
          <ZButton
            v-for="action in actions"
            :key="action.nextStatus"
            :variant="action.primary ? 'primary' : 'secondary'"
            :size="compact ? 'md' : 'lg'"
            block
            :loading="busy && action.primary"
            :disabled="busy || anyCupPending"
            @click="emit('advance', action.nextStatus)"
          >
            {{ action.label }}
          </ZButton>
        </div>
    </div>
  </article>
</template>
