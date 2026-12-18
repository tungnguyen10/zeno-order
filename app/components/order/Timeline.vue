<script setup lang="ts">
import { formatClock, type TrackingStep, type TrackingStepState } from '~/utils/order-tracking'

const props = defineProps<{ steps: TrackingStep[], cupsDone: number, cupsTotal: number }>()

const node: Record<TrackingStepState, string> = {
  done: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-400/15 dark:text-emerald-200',
  current: 'bg-primary text-(--zeno-on-primary) ring-4 ring-primary/20',
  todo: 'bg-(--zeno-surface-inset) text-dimmed',
  cancelled: 'bg-red-100 text-red-700 dark:bg-red-400/15 dark:text-red-200',
}
const title: Record<TrackingStepState, string> = {
  done: 'text-default',
  current: 'font-semibold text-default',
  todo: 'text-muted',
  cancelled: 'font-semibold text-red-700 dark:text-red-300',
}
const stateText: Record<TrackingStepState, string> = {
  done: 'đã xong',
  current: 'đang diễn ra',
  todo: 'chưa tới',
  cancelled: '',
}

function nodeIcon(step: TrackingStep): string {
  return step.state === 'done' ? 'i-lucide-check' : step.icon
}

// Đường nối tới bước sau: liền và có màu khi đơn đã tới bước sau, nét đứt khi chưa.
function connector(index: number): string {
  const next = props.steps[index + 1]?.state
  if (next === 'cancelled') return 'border-red-300 dark:border-red-400/40'
  if (next === 'done') return 'border-emerald-300 dark:border-emerald-400/40'
  if (next === 'current') return 'border-primary/50'
  return 'border-dashed border-default'
}

// Hàng ly nhỏ dưới bước "Đang làm món": dễ nhìn hơn con số khi đơn nhiều ly. Đơn quá nhiều ly chỉ hiện chữ.
const showCups = (step: TrackingStep) => step.status === 'PREPARING' && step.state === 'current' && props.cupsTotal > 1 && props.cupsTotal <= 12
</script>

<template>
  <ol class="flex flex-col" aria-label="Tiến độ đơn hàng">
    <li
      v-for="(step, index) in steps"
      :key="step.status"
      class="relative flex gap-3 pb-6 last:pb-0"
      :data-state="step.state"
      :aria-current="step.state === 'current' ? 'step' : undefined"
    >
      <span
        v-if="index < steps.length - 1"
        class="absolute bottom-1 left-4 top-10 -translate-x-1/2 border-l-2"
        :class="connector(index)"
        aria-hidden="true"
      />
      <span class="relative grid size-8 shrink-0 place-items-center rounded-full" :class="node[step.state]" aria-hidden="true">
        <UIcon :name="nodeIcon(step)" class="size-4" />
      </span>
      <div class="min-w-0 flex-1 pt-1">
        <div class="flex items-baseline justify-between gap-3">
          <p :class="title[step.state]">
            {{ step.title }}<span v-if="stateText[step.state]" class="sr-only">, {{ stateText[step.state] }}</span>
          </p>
          <time v-if="step.at" :datetime="step.at" class="shrink-0 font-mono text-xs tabular-nums text-muted">{{ formatClock(step.at) }}</time>
        </div>
        <p v-if="step.hint" class="mt-0.5 text-sm text-muted">
          {{ step.hint }}
        </p>
        <div v-if="showCups(step)" class="mt-2 flex flex-wrap gap-1" aria-hidden="true" data-testid="cup-progress">
          <UIcon
            v-for="cup in cupsTotal"
            :key="cup"
            name="i-lucide-cup-soda"
            class="size-5"
            :class="cup <= cupsDone ? 'text-primary' : 'text-dimmed opacity-50'"
          />
        </div>
      </div>
    </li>
  </ol>
</template>
