<script setup lang="ts">
import { formatVnClock } from '#shared/vn-date'

const open = defineModel<boolean>('open', { default: false })
const props = defineProps<{ pausedUntil: string | null, now: number, saving?: boolean }>()
const emit = defineEmits<{ pause: [minutes: 0 | 30 | 60] }>()

const paused = computed(() => props.pausedUntil !== null && Date.parse(props.pausedUntil) > props.now)
const until = computed(() => (props.pausedUntil ? formatVnClock(new Date(props.pausedUntil)) : ''))
</script>

<template>
  <ZSheet
    v-model:open="open"
    title="Tạm ngưng nhận đơn"
    description="Khách vẫn xem được thực đơn nhưng chưa đặt được. Dùng khi bếp quá tải."
  >
    <p v-if="paused" class="mb-3 text-default">Đang tạm ngưng đến {{ until }}.</p>
    <div class="flex flex-col gap-2">
      <ZButton variant="secondary" size="lg" block icon="i-lucide-pause" :disabled="saving" @click="emit('pause', 30)">
        Tạm ngưng 30 phút
      </ZButton>
      <ZButton variant="secondary" size="lg" block icon="i-lucide-pause" :disabled="saving" @click="emit('pause', 60)">
        Tạm ngưng 1 giờ
      </ZButton>
      <ZButton v-if="paused" size="lg" block icon="i-lucide-play" :loading="saving" :disabled="saving" @click="emit('pause', 0)">
        Mở lại nhận đơn
      </ZButton>
    </div>
  </ZSheet>
</template>
