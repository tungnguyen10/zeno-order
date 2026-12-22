<script setup lang="ts">
import { shortOrderNumber } from '#shared/order-number'
import { TABLE_REQUEST_LABELS } from '#shared/table-requests'
import type { TableRequestNotice } from '#shared/types/orders'

// Bàn đang gọi nhân viên / xin thanh toán: nằm trên đầu bảng đơn tới khi có người bấm "Xong" (khác toast, không tự mất).
const props = defineProps<{ requests: TableRequestNotice[], now: number }>()
defineEmits<{ resolve: [request: TableRequestNotice], collect: [request: TableRequestNotice] }>()

function ago(at: string): string {
  const minutes = Math.max(0, Math.floor((props.now - new Date(at).getTime()) / 60_000))
  return minutes < 1 ? 'vừa xong' : `${minutes} phút trước`
}
</script>

<template>
  <section v-if="requests.length" aria-label="Bàn đang gọi" class="flex flex-col gap-2" data-testid="table-requests">
    <ul class="flex flex-col gap-2">
      <li
        v-for="request in requests"
        :key="request.id"
        class="flex items-center gap-3 rounded-md px-3 py-2 ring-1"
        :class="request.kind === 'BILL' ? 'bg-success/10 ring-success/30' : 'bg-info/10 ring-info/30'"
        :data-testid="`table-request-${request.kind}`"
      >
        <span
          class="flex size-10 shrink-0 items-center justify-center rounded-full text-white"
          :class="request.kind === 'BILL' ? 'bg-success' : 'bg-info'"
        >
          <UIcon :name="request.kind === 'BILL' ? 'i-lucide-receipt' : 'i-lucide-bell-ring'" class="size-5" />
        </span>
        <p class="flex min-w-0 flex-1 flex-col">
          <span class="break-words font-semibold text-default">{{ request.tableName ?? 'Khách tại bàn' }} {{ TABLE_REQUEST_LABELS[request.kind] }}</span>
          <span class="text-sm text-muted">Đơn <span class="font-mono">{{ shortOrderNumber(request.dailyNumber) }}</span> · {{ ago(request.at) }}</span>
        </p>
        <ZButton
          v-if="request.kind === 'BILL'"
          icon="i-lucide-banknote"
          :aria-label="`Thu tiền ${request.tableName ?? 'khách'}`"
          :data-testid="`table-request-collect`"
          @click="$emit('collect', request)"
        >
          Thu tiền
        </ZButton>
        <ZButton variant="secondary" icon="i-lucide-check" :aria-label="`Xong: ${request.tableName ?? 'khách'} ${TABLE_REQUEST_LABELS[request.kind]}`" @click="$emit('resolve', request)">
          Xong
        </ZButton>
      </li>
    </ul>
  </section>
</template>
