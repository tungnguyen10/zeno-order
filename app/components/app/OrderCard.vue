<script setup lang="ts">
import { cupProgressLabel } from '~/utils/kitchen'
import { orderPlaceLabel, paymentTone } from '~/utils/order-view'
import { formatAge } from '~/utils/time-ago'
import type { OrderStatus } from '#shared/enums'
import { formatVnd } from '#shared/money'
import { PAYMENT_STATUS_LABELS, canCompleteWithCash, canMarkCashPaid, primaryAction } from '#shared/order-flow'
import { shortOrderNumber } from '#shared/order-number'
import type { BoardOrder } from '#shared/types/orders'

const props = defineProps<{ order: BoardOrder, busy?: boolean, now: number, callLocked?: boolean }>()
const emit = defineEmits<{ advance: [status: OrderStatus, collectCash?: boolean], markPaid: [], open: [], call: [] }>()

const MAX_LINES = 3
const action = computed(() => primaryAction(props.order))
// Đơn trả khi nhận ở bước cuối: một chạm vừa thu tiền vừa hoàn tất, để không còn đơn đã giao mà quên thu.
const collectAndComplete = computed(() => canCompleteWithCash(props.order))
const canPay = computed(() => canMarkCashPaid(props.order) && !collectAndComplete.value)
const where = computed(() => orderPlaceLabel(props.order))
// Đơn mang đi đã xong: gọi lại số trên màn gọi số (thiết bị quay ra phía khách không có nút bấm).
const canCall = computed(() => props.order.fulfillmentType === 'PICKUP' && props.order.status === 'READY')
const lines = computed(() => props.order.items.slice(0, MAX_LINES))
const hidden = computed(() => Math.max(0, props.order.items.length - MAX_LINES))
const contact = computed(() => [props.order.customerName, props.order.customerPhone].filter(Boolean).join(' · '))
// Đơn đang làm: số gọi lớn để đọc/gọi tại quầy. Đơn đã đóng (tab "Khác"): số đầy đủ, vì số gọi lặp lại mỗi ngày.
const closed = computed(() => props.order.status === 'COMPLETED' || props.order.status === 'CANCELLED')
const label = computed(() => (closed.value ? props.order.orderNumber : shortOrderNumber(props.order.dailyNumber)))
</script>

<template>
  <article :data-testid="`order-card-${order.publicCode}`">
    <ZCard variant="flat" padding="md">
      <div class="flex flex-col gap-3">
        <button
          type="button"
          class="flex min-h-11 w-full flex-col gap-2 rounded-md text-left outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          :aria-label="`Xem chi tiết đơn ${label}`"
          @click="emit('open')"
        >
          <span class="flex items-center justify-between gap-3">
            <span class="flex min-w-0 flex-wrap items-center gap-2">
              <AppOrderNumber :value="label" class="min-w-0 font-semibold text-default" :class="closed ? 'text-lg' : 'text-2xl'" data-testid="order-number" />
              <AppCancelledBadge :by="order.cancelledBy" />
            </span>
            <span class="flex shrink-0 items-center gap-2">
              <ZBadge v-if="order.latePayment" status="warning" size="sm">Chuyển muộn</ZBadge>
              <ZBadge :status="paymentTone(order.paymentStatus)" size="sm">{{ PAYMENT_STATUS_LABELS[order.paymentStatus] }}</ZBadge>
            </span>
          </span>
          <span class="flex items-center justify-between gap-3 text-sm text-muted">
            <span class="font-medium text-default">{{ where }}</span>
            <span>{{ formatAge(order.createdAt, now) }}</span>
          </span>
          <span v-if="order.status === 'PREPARING' && order.cupsTotal > 0" class="block text-sm font-medium text-default" data-testid="order-cups">{{ cupProgressLabel(order) }}</span>
          <span v-if="contact" class="block text-sm text-muted">{{ contact }}</span>
          <AppOrderFlags :flags="order.flags" />
          <span class="flex flex-col gap-1">
            <span v-for="item in lines" :key="item.id" class="block text-base text-default">
              <span class="font-semibold">{{ item.qty }}×</span> {{ item.name }}
              <span v-if="item.options.length" class="block text-[13px] text-muted">{{ item.options.join(', ') }}</span>
            </span>
            <span v-if="hidden > 0" class="block text-sm text-muted">+{{ hidden }} món nữa</span>
          </span>
          <span v-if="order.notes" class="block rounded-md bg-(--zeno-surface-inset) px-3 py-2 text-sm text-default">Ghi chú: {{ order.notes }}</span>
          <span class="block text-right font-mono text-lg font-semibold text-default">{{ formatVnd(order.totalVnd) }}</span>
        </button>

        <div v-if="action || canPay || canCall" class="flex flex-col gap-2">
          <template v-if="action && collectAndComplete">
            <ZButton
              size="lg"
              block
              icon="i-lucide-banknote"
              :loading="busy"
              :disabled="busy"
              @click="emit('advance', action.nextStatus, true)"
            >
              Thu {{ formatVnd(order.totalVnd) }} · {{ action.label }}
            </ZButton>
            <ZButton
              variant="secondary"
              size="lg"
              block
              :disabled="busy"
              @click="emit('advance', action.nextStatus)"
            >
              {{ action.label }} (chưa thu)
            </ZButton>
          </template>
          <ZButton
            v-else-if="action"
            size="lg"
            block
            :loading="busy"
            :disabled="busy"
            @click="emit('advance', action.nextStatus)"
          >
            {{ action.label }}
          </ZButton>
          <ZButton
            v-if="canPay"
            variant="secondary"
            size="lg"
            block
            icon="i-lucide-banknote"
            :disabled="busy"
            @click="emit('markPaid')"
          >
            Đã thu tiền mặt
          </ZButton>
          <ZButton
            v-if="canCall"
            variant="secondary"
            size="lg"
            block
            icon="i-lucide-megaphone"
            :disabled="busy || callLocked"
            @click="emit('call')"
          >
            Gọi lại số {{ label }}
          </ZButton>
        </div>
      </div>
    </ZCard>
  </article>
</template>
