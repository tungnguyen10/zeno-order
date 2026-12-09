<script setup lang="ts">
import { MAX_WARDS_PER_ZONE } from '#shared/schemas/fulfillment'
import { filterByQuery } from '#shared/text-search'
import { findWard, listProvinces, listWards } from '#shared/vn-admin'

const props = defineProps<{ takenBy: Record<string, string>, initialProvince?: string, storedNames?: Record<string, string> }>()
const selected = defineModel<string[]>({ required: true })

const PROVINCE_KEY = 'zeno-ward-province'
const provinces = listProvinces()
const provinceItems = provinces.map(item => ({ label: item.name, value: item.code }))
const firstSelectedProvince = selected.value[0] ? findWard(selected.value[0])?.provinceCode : undefined
const province = ref(props.initialProvince ?? firstSelectedProvince ?? provinces[0]!.code)
const provinceModel = computed<string | undefined>({
  get: () => province.value,
  set: (code) => { if (code) province.value = code },
})
const query = ref('')

// Đọc ở onMounted để SSR và client render giống nhau.
onMounted(() => {
  if (props.initialProvince || firstSelectedProvince) return
  const remembered = localStorage.getItem(PROVINCE_KEY)
  if (remembered && provinces.some(item => item.code === remembered)) province.value = remembered
})
watch(province, (code) => {
  try { localStorage.setItem(PROVINCE_KEY, code) }
  catch { /* private mode */ }
})

const wards = computed(() => filterByQuery(listWards(province.value), query.value, ward => ward.name))
// Mã không còn trong danh mục vẫn hiện tên đã lưu và được đánh dấu để chủ quán biết mà chọn lại.
const chips = computed(() => selected.value.map((code) => {
  const known = findWard(code)
  return { code, name: known?.name ?? props.storedNames?.[code] ?? code, outdated: !known }
}))

function toggle(code: string) {
  selected.value = selected.value.includes(code) ? selected.value.filter(item => item !== code) : [...selected.value, code]
}

function isDisabled(code: string): boolean {
  if (selected.value.includes(code)) return false
  return !!props.takenBy[code] || selected.value.length >= MAX_WARDS_PER_ZONE
}
</script>

<template>
  <div class="flex flex-col gap-3">
    <ZSearchSelect
      v-model="provinceModel"
      aria-label="Tỉnh/Thành phố"
      size="lg"
      placeholder="Chọn tỉnh/thành phố"
      search-placeholder="Tìm tỉnh/thành phố…"
      :items="provinceItems"
    />

    <ZInput v-model="query" type="search" icon="i-lucide-search" aria-label="Tìm phường/xã" placeholder="Tìm phường/xã" autocomplete="off" />

    <ul v-if="chips.length > 0" class="flex flex-wrap gap-2" aria-label="Phường/xã đã chọn">
      <li v-for="chip in chips" :key="chip.code">
        <button
          type="button"
          class="inline-flex min-h-11 items-center gap-1 rounded-md bg-(--zeno-surface-inset) px-3 text-sm text-default"
          :aria-label="`Bỏ ${chip.name}`"
          @click="toggle(chip.code)"
        >
          {{ chip.name }}
          <span v-if="chip.outdated" class="text-xs text-warning">(không còn trong danh mục)</span>
          <UIcon name="i-lucide-x" class="size-4" aria-hidden="true" />
        </button>
      </li>
    </ul>
    <p class="text-sm text-muted">
      Đã chọn {{ selected.length }}/{{ MAX_WARDS_PER_ZONE }} phường/xã
    </p>

    <ul class="max-h-72 overflow-y-auto rounded-md ring-1 ring-default" aria-label="Danh sách phường/xã">
      <li v-for="ward in wards" :key="ward.code">
        <label class="flex min-h-11 cursor-pointer items-center gap-3 px-3 py-1" :class="{ 'opacity-60': isDisabled(ward.code) }">
          <input
            type="checkbox"
            class="size-5 accent-(--ui-primary)"
            :checked="selected.includes(ward.code)"
            :disabled="isDisabled(ward.code)"
            @change="toggle(ward.code)"
          >
          <span class="text-sm text-default">{{ ward.name }}</span>
          <span v-if="takenBy[ward.code]" class="text-xs text-muted">đã thuộc “{{ takenBy[ward.code] }}”</span>
        </label>
      </li>
      <li v-if="wards.length === 0" class="px-3 py-3 text-sm text-muted">
        Không tìm thấy phường/xã phù hợp.
      </li>
    </ul>
  </div>
</template>
