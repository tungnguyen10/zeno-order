<script setup lang="ts">
import { filterProducts } from '#shared/menu-search'

const open = defineModel<boolean>('open', { default: false })
const props = defineProps<{ storeId: string | null }>()

const availability = useProductAvailability(computed(() => props.storeId))
const { products, loading, loadError, pendingIds } = availability
const query = ref('')
const shown = computed(() => filterProducts(products.value, query.value))

watch(open, (isOpen) => {
  if (!isOpen) return
  query.value = ''
  void availability.load()
})
</script>

<template>
  <ZSheet v-model:open="open" title="Hết món" description="Tắt món đã hết để khách không đặt được nữa. Bật lại khi có hàng.">
    <div class="flex flex-col gap-3">
      <ZInput v-model="query" type="search" inputmode="search" icon="i-lucide-search" aria-label="Tìm món" placeholder="Tìm món" autocomplete="off" />

      <div v-if="loading" class="flex flex-col gap-2" aria-busy="true" aria-label="Đang tải món">
        <USkeleton v-for="i in 4" :key="i" class="h-11 w-full rounded-md" />
      </div>

      <ZAlert v-else-if="loadError" color="error" title="Không tải được thực đơn" :description="loadError">
        <template #actions>
          <ZButton variant="secondary" size="sm" icon="i-lucide-refresh-cw" @click="availability.load()">
            Thử lại
          </ZButton>
        </template>
      </ZAlert>

      <p v-else-if="shown.length === 0" class="py-6 text-center text-muted">
        {{ products.length === 0 ? 'Quán chưa có món nào đang bán.' : 'Không có món nào khớp.' }}
      </p>

      <ul v-else class="flex flex-col divide-y divide-default" aria-label="Danh sách món">
        <li v-for="product in shown" :key="product.id" class="flex items-center justify-between gap-3">
          <ZSwitch
            :model-value="product.isAvailable"
            :label="product.name"
            description="Còn món"
            :disabled="pendingIds.has(product.id)"
            class="min-w-0 flex-1"
            @update:model-value="availability.toggle(product, $event)"
          />
          <ZBadge v-if="!product.isAvailable" status="error" size="sm">Hết</ZBadge>
        </li>
      </ul>
    </div>
  </ZSheet>
</template>
