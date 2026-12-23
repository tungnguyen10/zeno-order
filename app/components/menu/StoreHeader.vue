<script setup lang="ts">
import type { PublicModes } from '#shared/types/catalog'

const props = defineProps<{
  name: string
  isAcceptingOrders: boolean
  modes: PublicModes
  tableLabel?: string | null
}>()

// Khách đang ngồi tại bàn (quét QR của bàn) chỉ gọi món tại bàn: không hiện Mang đi / Giao hàng cho khỏi nhầm.
const chips = computed(() => {
  if (props.tableLabel) return []
  const list: { label: string, icon: string }[] = []
  if (props.modes.pickup) list.push({ label: 'Mang đi', icon: 'i-lucide-shopping-bag' })
  if (props.modes.delivery.available) list.push({ label: 'Giao hàng', icon: 'i-lucide-bike' })
  return list
})
</script>

<template>
  <header class="flex flex-col gap-3">
    <div class="flex items-start justify-between gap-3">
      <h1 data-testid="store-name" class="text-h2 min-w-0 break-words text-default">
        {{ name }}
      </h1>
      <ZBadge
        :status="isAcceptingOrders ? 'success' : 'warning'"
        :icon="isAcceptingOrders ? 'i-lucide-circle-dot' : 'i-lucide-pause'"
        class="mt-2 shrink-0"
      >
        {{ isAcceptingOrders ? 'Đang nhận đơn' : 'Tạm nghỉ' }}
      </ZBadge>
    </div>
    <div v-if="tableLabel" class="flex items-center gap-3 rounded-lg bg-(--zeno-surface-inset) px-4 py-3" data-testid="table-banner">
      <span class="flex size-11 shrink-0 items-center justify-center rounded-full bg-primary text-(--zeno-on-primary)">
        <UIcon name="i-lucide-armchair" class="size-5" />
      </span>
      <p class="flex min-w-0 flex-1 flex-col">
        <span class="text-sm text-muted">Bạn đang ngồi</span>
        <span class="break-words text-xl font-bold leading-tight text-default">{{ tableLabel }}</span>
      </p>
      <p class="max-w-[9rem] text-end text-sm leading-snug text-muted">Món sẽ được mang ra tận bàn</p>
    </div>
    <ul v-else-if="chips.length" class="flex flex-wrap gap-2" aria-label="Hình thức nhận món">
      <li v-for="chip in chips" :key="chip.label">
        <ZBadge status="neutral" size="sm" :icon="chip.icon">
          {{ chip.label }}
        </ZBadge>
      </li>
    </ul>
  </header>
</template>
