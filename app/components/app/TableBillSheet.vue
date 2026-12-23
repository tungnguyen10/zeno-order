<script setup lang="ts">
import { formatVnd } from '#shared/money'
import { STATUS_LABELS } from '#shared/order-flow'
import { shortOrderNumber } from '#shared/order-number'
import type { CollectTableBillResponse, TableBillResponse } from '#shared/types/orders'
import { formatVnClock } from '#shared/vn-date'

// Thu tiền mặt cả bàn một lần: liệt kê mọi đơn tại bàn chưa trả của bàn, cộng tổng, bấm một nút là ghi nhận hết.
// Mở từ yêu cầu "xin thanh toán" hoặc từ chi tiết một đơn tại bàn; `orderId` là đơn bất kỳ của bàn đó.
const props = defineProps<{ storeId: string | null, orderId: string | null }>()
const emit = defineEmits<{ close: [], paid: [result: CollectTableBillResponse] }>()

const api = useApi()
const toast = useToast()
const bill = ref<TableBillResponse | null>(null)
const loading = ref(false)
const error = ref<string | null>(null)
const paying = ref(false)
let version = 0

const open = computed({
  get: () => props.orderId !== null,
  set: (value: boolean) => {
    if (!value) emit('close')
  },
})
const base = computed(() => `/api/stores/${props.storeId}/orders/${props.orderId}/table-bill`)
const title = computed(() => (bill.value?.tableName ? `Thu tiền ${bill.value.tableName}` : 'Thu tiền cả bàn'))

async function load() {
  if (!props.storeId || !props.orderId) return
  const mine = ++version
  loading.value = bill.value === null
  error.value = null
  try {
    const response = await api<TableBillResponse>(base.value)
    if (mine === version) bill.value = response
  }
  catch (err) {
    if (mine === version) error.value = extractApiError(err).message
  }
  finally {
    if (mine === version) loading.value = false
  }
}

watch(() => [props.storeId, props.orderId], () => {
  version++
  bill.value = null
  paying.value = false
  if (props.orderId) void load()
}, { immediate: true })

async function collect() {
  const current = bill.value
  if (!current || current.orders.length === 0 || paying.value) return
  paying.value = true
  try {
    const result = await api<CollectTableBillResponse>(base.value, {
      method: 'POST',
      body: { orderIds: current.orders.map(order => order.id), expectedTotalVnd: current.totalVnd },
    })
    toast.add({ color: 'success', title: `Đã thu ${formatVnd(result.totalVnd)}`, description: `${current.tableName ?? 'Bàn'} · ${result.paidCount} đơn` })
    emit('paid', result)
    emit('close')
  }
  catch (err) {
    const apiError = extractApiError(err)
    if (apiError.code === 'STATUS_CONFLICT') {
      toast.add({ color: 'warning', title: 'Bàn vừa có thay đổi', description: 'Đã tải lại phiếu, xem lại tổng tiền rồi thu.' })
      await load()
    }
    else toast.add(orderActionToast(err))
  }
  finally {
    paying.value = false
  }
}
</script>

<template>
  <ZSheet v-model:open="open" :title="title" description="Các đơn tại bàn chưa trả tiền, cũ nhất trước.">
    <div v-if="loading" class="flex flex-col gap-2" aria-busy="true" aria-label="Đang tải phiếu">
      <USkeleton v-for="i in 2" :key="i" class="h-16 w-full rounded-md" />
    </div>
    <ZAlert v-else-if="error" color="error" title="Không tải được phiếu thu" :description="error">
      <template #actions>
        <ZButton variant="secondary" size="sm" icon="i-lucide-refresh-cw" @click="load()">Thử lại</ZButton>
      </template>
    </ZAlert>
    <p v-else-if="bill && bill.orders.length === 0" class="py-6 text-center text-muted" data-testid="table-bill-empty">
      Bàn này không còn đơn nào chưa trả tiền.
    </p>
    <ul v-else-if="bill" class="flex flex-col divide-y divide-(--ui-border)" data-testid="table-bill" aria-label="Các đơn của bàn">
      <li v-for="order in bill.orders" :key="order.id" class="flex flex-col gap-1 py-3" :data-testid="`table-bill-${order.publicCode}`">
        <p class="flex items-baseline justify-between gap-3">
          <span class="flex items-baseline gap-2">
            <span class="font-mono text-lg font-semibold text-default">{{ shortOrderNumber(order.dailyNumber) }}</span>
            <span class="text-sm text-muted">{{ formatVnClock(new Date(order.createdAt)) }} · {{ STATUS_LABELS[order.status] }}</span>
          </span>
          <span class="font-mono text-default">{{ formatVnd(order.totalVnd) }}</span>
        </p>
        <p class="text-sm text-muted">
          <template v-for="(item, index) in order.items" :key="index">
            <template v-if="index > 0"> · </template>{{ item.qty }}× {{ item.name }}<template v-if="item.options.length"> ({{ item.options.join(', ') }})</template>
          </template>
        </p>
      </li>
    </ul>

    <template v-if="bill && bill.orders.length > 0" #footer>
      <div class="flex flex-col gap-3">
        <p class="flex items-baseline justify-between text-lg">
          <span class="text-default">Tổng {{ bill.orders.length }} đơn</span>
          <span class="font-mono text-xl font-semibold text-default" data-testid="table-bill-total">{{ formatVnd(bill.totalVnd) }}</span>
        </p>
        <ZButton size="lg" block icon="i-lucide-banknote" :loading="paying" :disabled="paying" data-testid="table-bill-collect" @click="collect()">
          Đã thu tiền mặt · {{ formatVnd(bill.totalVnd) }}
        </ZButton>
      </div>
    </template>
  </ZSheet>
</template>
