<script setup lang="ts">
import { flagLabel } from '#shared/order-flags'
import type { OrderFlag } from '#shared/types/orders'

defineProps<{ flags?: OrderFlag[] }>()
</script>

<template>
  <!-- Dùng span có role (không dùng ul) vì thẻ đơn đặt thông tin bên trong một nút bấm, chỉ cho phép phrasing content. -->
  <span v-if="flags?.length" class="flex flex-wrap gap-1.5" role="list" aria-label="Cần chú ý">
    <span v-for="flag in flags" :key="flag.kind" role="listitem">
      <ZBadge status="warning" size="sm" icon="i-lucide-triangle-alert" class="whitespace-nowrap">{{ flagLabel(flag) }}</ZBadge>
    </span>
  </span>
</template>
