<script setup lang="ts">
import type { PublicMenu } from '#shared/types/catalog'
import type { PublicDisplayInfo, PublicDisplayLive } from '#shared/types/displays'

// TV mở bằng link riêng của quán (Cài đặt → Màn hình TV), không cần đăng nhập: TV bếp hoặc TV bảng món cho khách.
// Chỉ để xem. Link bị thu hồi thì màn thôi hiện dữ liệu ở lần cập nhật kế tiếp.
definePageMeta({ layout: false })

const route = useRoute()
const token = computed(() => String(route.params.token ?? ''))
const base = computed(() => `/api/public/displays/${encodeURIComponent(token.value)}`)

const { data: info, error: infoError } = await useFetch<PublicDisplayInfo>(base, { key: `display-${token.value}` })
const revoked = ref(infoError.value?.statusCode === 404)

useHead(() => ({
  title: info.value ? `${info.value.kind === 'KITCHEN' ? 'Bếp' : 'Thực đơn'} · ${info.value.store.name}` : 'Màn hình TV',
  meta: [{ name: 'robots', content: 'noindex, nofollow' }],
}))

const live = ref<PublicDisplayLive | null>(null)
const stale = ref(false)
const loading = ref(true)
const now = ref(Date.now())

async function refreshLive() {
  if (revoked.value || !info.value) return
  try {
    live.value = await $fetch<PublicDisplayLive>(`${base.value}/live`, { cache: 'no-store' })
    stale.value = false
  }
  catch (err) {
    if (extractApiError(err).code === 'NOT_FOUND') revoked.value = true
    else stale.value = true
  }
  finally {
    loading.value = false
  }
}

// Thực đơn đổi ít: tải lại mỗi phút (đường menu công khai, có cache ngắn).
const menu = ref<PublicMenu | null>(null)
async function refreshMenu() {
  if (revoked.value || info.value?.kind !== 'MENU') return
  try {
    menu.value = await $fetch<PublicMenu>(`/api/public/stores/${encodeURIComponent(info.value.store.slug)}/menu`)
  }
  catch { /* Giữ thực đơn đang hiện; lần sau thử lại. */ }
}

useVisiblePolling(refreshLive, { intervalMs: 5000, enabled: () => !revoked.value })
useVisiblePolling(refreshMenu, { intervalMs: 60_000, enabled: () => !revoked.value && info.value?.kind === 'MENU' })
useVisiblePolling(() => {
  now.value = Date.now()
}, { intervalMs: 10_000 })
useScreenWakeLock()

const kitchen = computed(() => (live.value?.kind === 'KITCHEN' ? live.value : null))
const tables = computed(() => (live.value?.kind === 'MENU' ? live.value : null))
const menuUrl = computed(() => (info.value && import.meta.client ? `${window.location.origin}/s/${info.value.store.slug}` : ''))
</script>

<template>
  <div v-if="revoked || (infoError && !info)" class="flex h-dvh flex-col items-center justify-center gap-[1.5vw] bg-neutral-950 p-[4vw] text-center text-neutral-50" data-testid="display-unavailable">
    <UIcon name="i-lucide-tv-minimal" class="size-[6vw] min-h-16 min-w-16 text-neutral-500" aria-hidden="true" />
    <h1 class="text-[clamp(1.75rem,2.6vw,4rem)] font-bold">
      {{ revoked ? 'Link TV này không còn dùng được' : 'Không tải được màn hình TV' }}
    </h1>
    <p class="max-w-[60vw] text-[clamp(1.1rem,1.5vw,2.4rem)] text-neutral-300">
      {{ revoked ? 'Chủ quán đã thu hồi link hoặc link bị gõ sai. Vào Cài đặt → Màn hình TV để tạo link mới.' : 'Kiểm tra kết nối mạng của TV rồi tải lại trang.' }}
    </p>
  </div>

  <AppKitchenTvBoard
    v-else-if="info?.kind === 'KITCHEN'"
    :store-name="info.store.name"
    :waiting="kitchen?.waiting ?? []"
    :preparing="kitchen?.preparing ?? []"
    :done="kitchen?.done ?? []"
    :loading="loading"
    :load-error="stale && !kitchen"
    :stale="stale"
    :paused-until="kitchen?.pausedUntil ?? null"
    :now="now"
  />

  <MenuTvBoard
    v-else-if="info?.kind === 'MENU'"
    :store-name="info.store.name"
    :menu="menu"
    :tables="tables?.tables ?? []"
    :menu-url="menuUrl"
    :is-accepting-orders="tables?.isAcceptingOrders ?? true"
    :paused-until="tables?.pausedUntil ?? null"
    :stale="stale"
    :now="now"
  />
</template>
