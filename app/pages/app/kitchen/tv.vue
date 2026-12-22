<script setup lang="ts">
// Màn bếp cho TV: chỉ để xem cho rõ từ xa, không có nút bấm. Nhân viên thao tác trên điện thoại hoặc tablet
// (trang Bếp), TV tự cập nhật theo. Cách này cần đăng nhập tài khoản nhân viên một lần trên trình duyệt TV;
// không muốn đăng nhập thì chủ quán tạo link riêng cho TV trong Cài đặt (trang /tv/<mã>).
definePageMeta({ layout: false, middleware: ['auth', 'has-store'] })

const { activeStore } = useActiveStore()
const storeId = computed(() => activeStore.value?.id ?? null)
const kitchen = useKitchenQueue(storeId)
const { waiting, preparing, done, loading, loadError, stale } = kitchen

const now = ref(Date.now())
useVisiblePolling(() => kitchen.refresh(), { intervalMs: 5000 })
useVisiblePolling(() => {
  now.value = Date.now()
}, { intervalMs: 10_000 })
useScreenWakeLock()
const storePause = useStorePause(storeId)
useVisiblePolling(() => storePause.load(), { intervalMs: 30_000 })
watch(storeId, () => {
  void kitchen.reload()
  void storePause.load()
}, { immediate: true })

useHead({ title: 'Bếp · TV' })
</script>

<template>
  <AppKitchenTvBoard
    :store-name="activeStore?.name ?? null"
    :waiting="waiting"
    :preparing="preparing"
    :done="done"
    :loading="loading"
    :load-error="Boolean(loadError)"
    :stale="stale"
    :paused-until="storePause.pausedUntil.value"
    :now="now"
  />
</template>
