<script setup lang="ts">
import { formatDate } from '~/utils/order-view'
import { formatVnd } from '#shared/money'
import type { CustomerSummary } from '#shared/types/orders'

// Chỉ nhân viên thấy; số liệu chỉ tính đơn của cửa hàng này. Dữ liệu khách chỉ dùng nội bộ trong quán.
const props = defineProps<{ customer: CustomerSummary }>()

const history = computed(() => {
  const c = props.customer
  if (c.orderCount === 0 || !c.firstOrderAt || !c.lastOrderAt) return 'Chưa có đơn nào khác ở quán'
  const parts = [`${c.orderCount} đơn`, `lần đầu ${formatDate(c.firstOrderAt)}`]
  if (c.orderCount > 1) parts.push(`gần nhất ${formatDate(c.lastOrderAt)}`)
  return parts.join(' · ')
})
</script>

<template>
  <section class="flex flex-col gap-1 rounded-md bg-(--zeno-surface-inset) px-3 py-3" aria-label="Khách hàng" data-testid="customer-card">
    <p class="flex items-center gap-2 text-sm font-semibold text-default">
      <UIcon name="i-lucide-user-round" class="size-4 text-muted" aria-hidden="true" />
      {{ customer.orderCount > 1 ? 'Khách quen' : 'Khách hàng' }}<template v-if="customer.name"> · {{ customer.name }}</template>
    </p>
    <p class="text-sm text-default">{{ history }}</p>
    <p class="text-sm text-muted">
      Đã hoàn tất {{ customer.completedCount }} đơn · đã chi {{ formatVnd(customer.totalSpentVnd) }}
    </p>
  </section>
</template>
