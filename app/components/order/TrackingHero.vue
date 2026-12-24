<script setup lang="ts">
import type { TrackingHeadline, TrackingStep, TrackingTone } from '~/utils/order-tracking'

const props = defineProps<{ headline: TrackingHeadline, steps: TrackingStep[] }>()

const bubble: Record<TrackingTone, string> = {
  active: 'bg-primary text-(--zeno-on-primary)',
  success: 'bg-emerald-600 text-white dark:bg-emerald-500 dark:text-emerald-950',
  warning: 'bg-amber-500 text-amber-950',
  error: 'bg-red-100 text-red-700 dark:bg-red-400/15 dark:text-red-200',
}
const fill: Record<TrackingTone, string> = {
  active: 'bg-primary',
  success: 'bg-emerald-600 dark:bg-emerald-500',
  warning: 'bg-amber-500',
  error: 'bg-red-600 dark:bg-red-500',
}
// Vòng lan ra quanh biểu tượng: chỉ khi quán còn đang xử lý đơn, không khi đã xong hay đã hủy.
const pulsing = computed(() => props.headline.tone === 'active' || props.headline.tone === 'warning')
</script>

<template>
  <section class="flex flex-col gap-4" aria-labelledby="tracking-headline">
    <div class="flex items-center gap-4">
      <span class="relative grid size-14 shrink-0 place-items-center rounded-full" :class="bubble[headline.tone]" aria-hidden="true">
        <span v-if="pulsing" class="absolute inset-0 animate-ping rounded-full opacity-25 motion-reduce:hidden" :class="fill[headline.tone]" />
        <UIcon :name="headline.icon" class="relative size-7" />
      </span>
      <div class="min-w-0" aria-live="polite">
        <p id="tracking-headline" class="text-xl font-semibold leading-tight text-default" data-testid="order-status">{{ headline.title }}</p>
        <p v-if="headline.hint" class="mt-1 text-sm text-muted" data-testid="order-status-hint">
          {{ headline.hint }}
        </p>
      </div>
    </div>

    <!-- Mỗi bước một đoạn; đoạn đang diễn ra có vệt chạy. Chỉ để nhìn, nội dung đã có ở timeline bên dưới. Đơn hủy không cần thanh. -->
    <div v-if="headline.tone !== 'error'" class="flex gap-1.5" aria-hidden="true" data-testid="tracking-bar">
      <span
        v-for="step in steps"
        :key="step.status"
        class="relative h-1.5 flex-1 overflow-hidden rounded-full bg-(--zeno-surface-inset)"
        :data-state="step.state"
      >
        <span v-if="step.state === 'done'" class="absolute inset-0" :class="fill[headline.tone]" />
        <span v-else-if="step.state === 'current'" class="absolute inset-y-0 left-0 w-1/2 animate-track rounded-full motion-reduce:w-full motion-reduce:animate-none" :class="fill[headline.tone]" />
      </span>
    </div>
  </section>
</template>
