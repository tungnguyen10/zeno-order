<script setup lang="ts">
import { CANCELLED_BY_LABELS, type CancelledBy } from '#shared/order-flow'

defineProps<{ by?: CancelledBy | null, size?: 'sm' | 'md' }>()
</script>

<template>
  <!-- Chữ + biểu tượng, không chỉ dựa vào màu. -->
  <ZBadge v-if="by" status="error" :size="size ?? 'sm'" icon="i-lucide-ban" class="whitespace-nowrap" data-testid="cancelled-badge">
    ĐÃ HỦY · {{ CANCELLED_BY_LABELS[by] }}
  </ZBadge>
</template>
