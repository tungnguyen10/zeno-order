<script setup lang="ts">
import { formatVnd } from '#shared/money'

const props = defineProps<{
  slug: string
  /** Nằm trong panel giỏ hàng bên phải (màn rộng) thay vì nổi ở đáy màn hình. */
  inline?: boolean
}>()
const emit = defineEmits<{ open: [] }>()

const cart = useCart(props.slug)

// Thêm món thì thanh giỏ nảy nhẹ (thay cho thông báo "Đã thêm" che menu). Người dùng tắt chuyển động thì thôi.
const bump = ref(false)
let timer: ReturnType<typeof setTimeout> | undefined
watch(() => cart.count.value, (next, prev) => {
  if (!cart.ready.value || prev === undefined || next <= prev) return
  bump.value = false
  clearTimeout(timer)
  requestAnimationFrame(() => {
    bump.value = true
    timer = setTimeout(() => { bump.value = false }, 350)
  })
})
onBeforeUnmount(() => clearTimeout(timer))
</script>

<template>
  <div
    v-if="cart.ready.value && cart.count.value > 0"
    :class="inline ? '' : 'pointer-events-none fixed inset-x-0 bottom-0 z-40 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-2'"
  >
    <ZButton
      block
      size="lg"
      :icon="inline ? undefined : 'i-lucide-shopping-bag'"
      class="pointer-events-auto mx-auto max-w-2xl justify-between transition-transform duration-300 motion-reduce:transition-none"
      :class="{ 'scale-[1.03]': bump }"
      data-testid="cart-bar"
      :data-bump="bump || undefined"
      :aria-label="`Xem giỏ hàng, ${cart.count.value} món, ${formatVnd(cart.subtotalVnd.value)}`"
      @click="emit('open')"
    >
      <span>{{ inline ? 'Đặt món' : 'Giỏ' }} • {{ cart.count.value }} món</span>
      <span class="font-mono">{{ formatVnd(cart.subtotalVnd.value) }}</span>
    </ZButton>
  </div>
</template>
