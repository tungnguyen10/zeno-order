<script setup lang="ts">
import type { CallItem } from '#shared/types/orders'
import { createChime } from '~/utils/chime'
import { speakText } from '~/utils/call-board'

definePageMeta({ layout: 'owner', middleware: ['auth', 'has-store'], wide: true })

const SOUND_KEY = 'zeno:call-sound'
const SPEAK_KEY = 'zeno:call-speak'

const { activeStore } = useActiveStore()
const storeId = computed(() => activeStore.value?.id ?? null)

// Chuông và đọc số mặc định tắt; trình duyệt chỉ cho phát tiếng sau một lần chạm nên bật bằng nút.
const soundOn = ref(false)
const speakOn = ref(false)
const chime = createChime()
const canSpeak = ref(false)

function announce(items: CallItem[]) {
  if (soundOn.value) chime.play('ready')
  if (speakOn.value && canSpeak.value) {
    for (const item of items) {
      const utterance = new SpeechSynthesisUtterance(speakText(item))
      utterance.lang = 'vi-VN'
      window.speechSynthesis.speak(utterance)
    }
  }
}

const board = useCallBoard(storeId, announce)
const { preparing, ready, loading, loadError, stale, highlightId, skewMs } = board

// Thời gian chờ tính theo đồng hồ server, cập nhật mỗi 30 giây.
const nowMs = ref(Date.now())
const serverNow = computed(() => nowMs.value + skewMs.value)
useVisiblePolling(() => board.refresh(), { intervalMs: 3000 })
useVisiblePolling(() => { nowMs.value = Date.now() }, { intervalMs: 30_000 })
watch(storeId, () => void board.refresh(), { immediate: true })

// Nhấp nháy ngắn cho số mới nhất rồi tắt.
let highlightTimer: ReturnType<typeof setTimeout> | undefined
watch(highlightId, (id) => {
  clearTimeout(highlightTimer)
  if (id) highlightTimer = setTimeout(() => { highlightId.value = null }, 4000)
})

useScreenWakeLock()
const focus = useFocusModeScope()

function save(key: string, on: boolean) {
  try { localStorage.setItem(key, on ? 'on' : 'off') }
  catch { /* Giữ lựa chọn trong lần mở này. */ }
}
function toggleSound() {
  soundOn.value = !soundOn.value
  save(SOUND_KEY, soundOn.value)
  if (soundOn.value) {
    chime.unlock()
    chime.play('ready')
  }
}
function toggleSpeak() {
  speakOn.value = !speakOn.value
  save(SPEAK_KEY, speakOn.value)
}
onMounted(() => {
  canSpeak.value = 'speechSynthesis' in window && typeof window.SpeechSynthesisUtterance === 'function'
  try {
    soundOn.value = localStorage.getItem(SOUND_KEY) === 'on'
    speakOn.value = localStorage.getItem(SPEAK_KEY) === 'on'
  }
  catch { /* Mặc định tắt. */ }
  // Lựa chọn "bật" từ lần trước vẫn cần một lần chạm để trình duyệt cho phát tiếng.
  window.addEventListener('pointerdown', unlockOnce, { once: true })
})
function unlockOnce() {
  chime.unlock()
}
onBeforeUnmount(() => {
  clearTimeout(highlightTimer)
  window.removeEventListener('pointerdown', unlockOnce)
  chime.close()
})

useHead({ title: 'Màn hình gọi số' })
const empty = computed(() => preparing.value.length === 0 && ready.value.length === 0)
</script>

<template>
  <div class="@container flex flex-col gap-4">
    <AppPageHeader title="Gọi số" description="Số mang đi của hôm nay. Màn hình chỉ để xem; gọi lại số ở trang Đơn hàng.">
      <template #actions>
        <ZButton
          variant="ghost"
          :icon="soundOn ? 'i-lucide-bell' : 'i-lucide-bell-off'"
          :aria-pressed="soundOn"
          @click="toggleSound()"
        >
          {{ soundOn ? 'Chuông bật' : 'Chuông tắt' }}
        </ZButton>
        <ZButton
          v-if="canSpeak"
          variant="ghost"
          :icon="speakOn ? 'i-lucide-volume-2' : 'i-lucide-volume-x'"
          :aria-pressed="speakOn"
          @click="toggleSpeak()"
        >
          {{ speakOn ? 'Đọc số bật' : 'Đọc số tắt' }}
        </ZButton>
        <ZButton
          variant="ghost"
          :icon="focus.active.value ? 'i-lucide-minimize' : 'i-lucide-maximize'"
          :aria-pressed="focus.active.value"
          @click="focus.toggle()"
        >
          {{ focus.active.value ? 'Thoát toàn màn hình' : 'Toàn màn hình' }}
        </ZButton>
      </template>
    </AppPageHeader>

    <ZAlert v-if="stale" color="warning" title="Không cập nhật được, đang thử lại…" description="Các số bên dưới có thể chưa mới nhất." />

    <div v-if="loading" class="grid gap-4 @min-[720px]:grid-cols-2" aria-busy="true" aria-label="Đang tải">
      <USkeleton v-for="i in 2" :key="i" class="h-64 w-full rounded-lg" />
    </div>

    <ZAlert v-else-if="loadError" color="error" title="Không tải được màn hình gọi số" :description="loadError">
      <template #actions>
        <ZButton variant="secondary" size="sm" icon="i-lucide-refresh-cw" @click="board.refresh()">
          Thử lại
        </ZButton>
      </template>
    </ZAlert>

    <ZCard v-else-if="empty" variant="raised" padding="lg">
      <AppEmptyState icon="i-lucide-megaphone" title="Chưa có số nào" description="Đơn mang đi bếp đang làm và đã xong sẽ hiện ở đây." />
    </ZCard>

    <!-- 360px: xếp dọc, "Mời nhận món" lên trên. Rộng: hai cột, "Mời nhận món" bên phải và to hơn. -->
    <!-- Mỗi cột là một container riêng: số thẻ một hàng và cỡ số tính theo bề ngang của cột, không theo cả trang
         (tablet có thanh bên: cột hẹp hơn nhiều so với trang, thẻ chia theo trang thì số tràn ra và đè lên nhau). -->
    <div v-else class="flex flex-col gap-4 @min-[720px]:grid @min-[720px]:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] @min-[720px]:items-start">
      <section aria-labelledby="call-ready" aria-live="polite" class="@container flex flex-col gap-3 @min-[720px]:order-2">
        <h2 id="call-ready" class="text-xl font-semibold text-default">
          Mời nhận món <span class="text-muted">({{ ready.length }})</span>
        </h2>
        <p v-if="ready.length === 0" class="text-muted">Chưa có món nào xong.</p>
        <ul v-else class="grid grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] gap-3 @min-[400px]:grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] @min-[720px]:grid-cols-[repeat(auto-fill,minmax(13rem,1fr))]" data-testid="call-ready">
          <li v-for="item in ready" :key="item.id">
            <AppCallNumberCard :item="item" kind="ready" :now-ms="serverNow" :highlight="item.id === highlightId" />
          </li>
        </ul>
      </section>

      <section aria-labelledby="call-preparing" class="@container flex flex-col gap-3 @min-[720px]:order-1">
        <h2 id="call-preparing" class="text-xl font-semibold text-default">
          Đang làm <span class="text-muted">({{ preparing.length }})</span>
        </h2>
        <p v-if="preparing.length === 0" class="text-muted">Không có đơn đang làm.</p>
        <ul v-else class="grid grid-cols-[repeat(auto-fill,minmax(7.5rem,1fr))] gap-3 @min-[720px]:grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))]" data-testid="call-preparing">
          <li v-for="item in preparing" :key="item.id">
            <AppCallNumberCard :item="item" kind="preparing" :now-ms="serverNow" />
          </li>
        </ul>
      </section>
    </div>
  </div>
</template>
