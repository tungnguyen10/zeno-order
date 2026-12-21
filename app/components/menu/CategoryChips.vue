<script setup lang="ts">
const props = defineProps<{
  items: { id: string | null, name: string, imageUrl?: string | null }[]
  /** Danh mục đang xem (theo vị trí cuộn của trang); undefined = chưa có. */
  active?: string | null
}>()
const emit = defineEmits<{ select: [id: string | null] }>()
const list = useTemplateRef<HTMLUListElement>('list')

// Danh mục đang xem luôn nằm trong tầm nhìn của thanh: thanh tự cuộn ngang theo.
watch(() => props.active, async (id) => {
  await nextTick()
  const root = list.value
  const chip = root?.querySelector<HTMLElement>(`[data-chip="${id ?? 'other'}"]`)
  if (!root || !chip) return
  const target = chip.offsetLeft - (root.clientWidth - chip.offsetWidth) / 2
  root.scrollTo?.({ left: Math.max(0, target), behavior: 'smooth' })
})
</script>

<template>
  <nav aria-label="Danh mục" class="sticky top-0 z-10 -mx-4 bg-default/95 px-4 py-2 backdrop-blur">
    <ul ref="list" class="flex gap-2 overflow-x-auto [scrollbar-width:none]">
      <li v-for="item in items" :key="item.id ?? 'other'" class="shrink-0" :data-chip="item.id ?? 'other'">
        <button
          type="button"
          class="flex min-h-11 items-center gap-2 rounded-full pr-4 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-primary"
          :class="[
            active === item.id ? 'bg-primary text-(--zeno-on-primary)' : 'bg-(--zeno-surface) text-default ring-1 ring-default',
            item.imageUrl ? 'pl-1 pr-4' : 'px-4',
          ]"
          :aria-current="active === item.id ? 'true' : undefined"
          @click="emit('select', item.id)"
        >
          <img v-if="item.imageUrl" :src="item.imageUrl" alt="" width="36" height="36" class="size-9 shrink-0 rounded-full object-cover">
          {{ item.name }}
        </button>
      </li>
    </ul>
  </nav>
</template>
