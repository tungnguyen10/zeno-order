<script setup lang="ts">
import { filterByQuery } from '#shared/text-search'

const model = defineModel<string | undefined>()

const props = withDefaults(defineProps<{
  items: Array<{ label: string, value: string }>
  placeholder?: string
  searchPlaceholder?: string
  size?: 'md' | 'lg'
}>(), { size: 'md', searchPlaceholder: 'Tìm…' })

const term = ref('')
const visible = computed(() => filterByQuery(props.items, term.value, item => item.label))

const ui = computed(() => ({
  base: [
    'w-full rounded-md bg-(--zeno-surface-inset) text-base text-default shadow-inset ring-0',
    'hover:bg-(--zeno-surface-inset-hover) dark:inset-ring dark:inset-ring-(--zeno-border)',
    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary',
    props.size === 'lg' ? 'min-h-[52px] ps-4 pe-10' : 'min-h-12 ps-3.5 pe-10',
  ].join(' '),
  value: 'text-base font-medium',
  trailingIcon: 'size-5 text-muted',
  content: 'bg-(--zeno-surface) ring-default',
  item: 'min-h-11 items-center text-base',
}))
</script>

<template>
  <USelectMenu
    v-model="model"
    v-model:search-term="term"
    :items="visible"
    value-key="value"
    ignore-filter
    :placeholder="placeholder"
    :search-input="{ placeholder: searchPlaceholder }"
    variant="none"
    size="lg"
    :ui="ui"
  />
</template>
