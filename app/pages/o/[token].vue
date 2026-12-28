<script setup lang="ts">
import { customerPaymentLabel, fulfillmentSummary } from '~/utils/order-labels'
import { trackingHeadline, trackingSteps } from '~/utils/order-tracking'
import { isTerminalStatus } from '#shared/enums'
import { formatVnd } from '#shared/money'
import { shortOrderNumber } from '#shared/order-number'
import type { GuestCancelResponse, PublicOrderView } from '#shared/types/order'
import type { GuestTableRequestResponse } from '#shared/types/orders'
import type { TableRequestKind } from '#shared/table-requests'
import { createChime } from '~/utils/chime'
import { savePendingReorder } from '~/utils/pending-reorder'
import { becameReady, READY_VIBRATION, readyMessage } from '~/utils/ready-alert'
import { menuUrl } from '~/utils/reorder'

definePageMeta({ key: route => String(route.params.token) })

const order = ref<PublicOrderView | null>(null)
const isReady = computed(() => order.value?.status === 'READY')
const headline = computed(() => (order.value ? trackingHeadline(order.value) : null))
const steps = computed(() => (order.value ? trackingSteps(order.value) : []))
// Số gọi tại quầy (`0042`); số đầy đủ `YYMMDD-NNNN` chỉ là dòng phụ để đối chiếu với quán.
const callNumber = computed(() => (order.value ? shortOrderNumber(order.value.dailyNumber) : ''))

useHead({ title: computed(() => (isReady.value ? `🔔 ${callNumber.value} đã xong` : 'Theo dõi đơn hàng')), meta: [{ name: 'robots', content: 'noindex, nofollow' }, { name: 'referrer', content: 'no-referrer' }] })

const route = useRoute()
const token = String(route.params.token ?? '')
const origin = useRequestURL().origin
const toast = useToast()
const repaying = shallowRef(false)

async function repay() {
  if (repaying.value) return
  repaying.value = true
  try {
    await $fetch(`/api/public/orders/${encodeURIComponent(token)}/payment-attempts`, { method: 'POST' })
  }
  catch (err) {
    toast.add({ color: 'error', title: extractApiError(err).message })
  }
  finally {
    try { await refresh() }
    finally { repaying.value = false }
  }
}

const loading = ref(true)
const notFound = ref(false)
const connectionLost = ref(false)

// Nhiều lượt tải có thể chồng nhau (polling, sau khi gọi nhân viên, sau khi xin hoá đơn): chỉ lượt bắt đầu sau cùng
// được ghi, để một phản hồi cũ về muộn không xoá yêu cầu khách vừa gửi.
let refreshSeq = 0
async function refresh() {
  const seq = ++refreshSeq
  try {
    const next = await $fetch<PublicOrderView>(`/api/public/orders/${encodeURIComponent(token)}`)
    if (seq !== refreshSeq) return
    order.value = next
    connectionLost.value = false
    notFound.value = false
  }
  catch (err) {
    if (seq !== refreshSeq) return
    if (extractApiError(err).code === 'NOT_FOUND') notFound.value = true
    else connectionLost.value = true
  }
  finally {
    loading.value = false
  }
}

const finished = computed(() => (order.value ? isTerminalStatus(order.value.status) : false))

// Khách đang ngồi tại bàn: "Gọi thêm món" là việc chính, cùng hai nút gọi nhân viên / xin thanh toán.
const atTable = computed(() => order.value?.fulfillmentType === 'DINE_IN' && !!order.value.tableLabel)
const canRequest = computed(() => atTable.value && order.value?.status !== 'CANCELLED')
const openRequests = computed(() => new Set(order.value?.openRequests ?? []))
const lockedForEdit = computed(() => atTable.value && !!order.value && !order.value.canGuestCancel && !finished.value)
// Mỗi nút chờ riêng: đang gọi nhân viên vẫn xin hoá đơn được ngay, và ngược lại.
const requesting = shallowRef<ReadonlySet<TableRequestKind>>(new Set())
function setRequesting(kind: TableRequestKind, on: boolean) {
  const next = new Set(requesting.value)
  if (on) next.add(kind)
  else next.delete(kind)
  requesting.value = next
}

async function sendRequest(kind: TableRequestKind) {
  if (requesting.value.has(kind) || openRequests.value.has(kind)) return
  setRequesting(kind, true)
  try {
    await $fetch<GuestTableRequestResponse>(`/api/public/orders/${encodeURIComponent(token)}/requests`, { method: 'POST', body: { kind } })
    toast.add({ color: 'success', icon: 'i-lucide-check', title: kind === 'BILL' ? 'Đã báo quán, nhân viên sẽ mang hoá đơn tới' : 'Đã gọi, nhân viên sẽ tới bàn ngay' })
  }
  catch (err) {
    toast.add({ color: 'warning', title: extractApiError(err).message })
  }
  finally {
    try { await refresh() }
    finally { setRequesting(kind, false) }
  }
}

// Khách dùng lại mã bàn đã lưu trên máy để quay về đúng bàn (server chỉ giữ hash của mã bàn).
const recentEntry = useRecentOrders().find(token)
const backToMenu = computed(() => (order.value ? menuUrl(order.value.store.slug, recentEntry.value?.tableToken) : '/'))

// "Sửa đơn" = hủy đơn này rồi nạp lại giỏ để đặt đơn mới; chỉ khi bếp chưa bắt đầu làm.
const cancelIntent = ref<'edit' | 'cancel' | null>(null)
const cancelOpen = computed({ get: () => cancelIntent.value !== null, set: (open) => { if (!open) cancelIntent.value = null } })
const cancelling = shallowRef(false)

async function confirmCancel() {
  const current = order.value
  const intent = cancelIntent.value
  if (!current || !intent || cancelling.value) return
  cancelling.value = true
  try {
    const res = await $fetch<GuestCancelResponse>(`/api/public/orders/${encodeURIComponent(token)}/cancel`, {
      method: 'POST',
      body: { expectedStatus: current.status, intent: intent === 'edit' ? 'EDIT' : 'CANCEL' },
    })
    cancelIntent.value = null
    if (intent === 'edit') {
      savePendingReorder(sessionStorage, res.storeSlug, res.reorder)
      await navigateTo(backToMenu.value)
      return
    }
    toast.add({ color: 'success', title: `Đã hủy đơn ${shortOrderNumber(current.dailyNumber)}` })
    await refresh()
  }
  catch (err) {
    cancelIntent.value = null
    toast.add({ color: 'warning', title: extractApiError(err).message })
    await refresh()
  }
  finally {
    cancelling.value = false
  }
}
useVisiblePolling(refresh, { intervalMs: 4000, enabled: () => !notFound.value && !finished.value })

// Báo khi món xong: rung + chuông. Trình duyệt chỉ cho phát tiếng sau một thao tác của khách, nên mở khóa ở lần chạm/phím đầu tiên.
// Polling dừng khi khách khóa màn hình hoặc đổi tab, nên chỉ báo được khi họ quay lại; iOS không hỗ trợ rung.
const chime = createChime()
watch(() => order.value?.status ?? null, (next, prev) => {
  if (!becameReady(prev ?? null, next)) return
  navigator.vibrate?.(READY_VIBRATION)
  chime.play('ready')
})
function stopListeningForGesture() {
  window.removeEventListener('pointerdown', unlockSound)
  window.removeEventListener('keydown', unlockSound)
}
function unlockSound() {
  stopListeningForGesture()
  chime.unlock()
}
onMounted(() => {
  window.addEventListener('pointerdown', unlockSound)
  window.addEventListener('keydown', unlockSound)
})
onBeforeUnmount(() => {
  stopListeningForGesture()
  chime.close()
})
</script>

<template>
  <main class="mx-auto flex min-h-dvh w-full max-w-xl flex-col gap-5 px-4 pb-10 pt-[calc(1.25rem+env(safe-area-inset-top))]">
    <div v-if="loading" class="flex flex-col gap-4" role="status" aria-busy="true" aria-label="Đang tải đơn hàng">
      <div class="h-24 w-full animate-pulse rounded-md bg-(--zeno-surface-inset)" />
      <div class="h-48 w-full animate-pulse rounded-md bg-(--zeno-surface-inset)" />
      <div class="h-32 w-full animate-pulse rounded-md bg-(--zeno-surface-inset)" />
    </div>

    <AppEmptyState
      v-else-if="notFound"
      icon="i-lucide-search-x"
      heading-level="h1"
      title="Không tìm thấy đơn hàng"
      description="Link có thể bị thiếu hoặc sai. Hãy mở lại link bạn đã lưu, hoặc hỏi quán."
    />

    <ZAlert v-else-if="!order && connectionLost" color="warning" title="Chưa tải được đơn hàng" description="Kiểm tra kết nối mạng rồi thử lại.">
      <template #actions>
        <ZButton variant="secondary" @click="refresh">Thử lại</ZButton>
      </template>
    </ZAlert>

    <template v-else-if="order">
      <ZAlert v-if="order.status === 'READY'" color="success" icon="i-lucide-bell-ring" data-testid="ready-banner">
        <template #description>
          <p class="text-xl font-semibold">
            Món của bạn đã xong!
          </p>
          <p class="mt-1 text-base">
            {{ readyMessage(order.fulfillmentType) }}
          </p>
          <p class="mt-1 text-base">
            Số của bạn: <span class="font-mono text-lg font-semibold">{{ callNumber }}</span>
          </p>
        </template>
      </ZAlert>

      <header class="flex flex-col gap-2">
        <div class="flex items-center justify-between gap-3">
          <p class="text-sm text-muted">
            {{ order.store.name }}
          </p>
          <ZBadge v-if="atTable" status="neutral" icon="i-lucide-armchair" data-testid="tracking-table">{{ order.tableLabel }}</ZBadge>
        </div>
        <h1 class="flex flex-col gap-1">
          <span class="text-sm font-medium text-muted">Số của bạn</span>
          <span class="font-mono text-5xl font-semibold leading-none text-default" data-testid="order-call-number">{{ callNumber }}</span>
        </h1>
        <p class="text-sm text-muted">
          Mã đơn <AppOrderNumber :value="order.orderNumber" data-testid="order-number" />
        </p>
      </header>

      <ZCard v-if="headline" variant="elevated" padding="md">
        <OrderTrackingHero :headline="headline" :steps="steps" />
      </ZCard>

      <div v-if="atTable" class="flex flex-col gap-3" data-testid="table-actions">
        <ZButton :to="backToMenu" size="lg" block icon="i-lucide-plus">
          Gọi thêm món
        </ZButton>
        <div v-if="canRequest" class="grid grid-cols-2 gap-3">
          <ZButton
            v-for="item in ([{ kind: 'CALL_STAFF', label: 'Gọi nhân viên', done: 'Đã gọi', icon: 'i-lucide-bell-ring' }, { kind: 'BILL', label: 'Thanh toán', done: 'Đã xin hoá đơn', icon: 'i-lucide-receipt' }] as const)"
            :key="item.kind"
            variant="secondary"
            size="lg"
            block
            :icon="openRequests.has(item.kind) ? 'i-lucide-check' : item.icon"
            :loading="requesting.has(item.kind)"
            :disabled="openRequests.has(item.kind) || (item.kind === 'BILL' && order.paymentStatus === 'PAID')"
            :data-testid="`request-${item.kind}`"
            @click="sendRequest(item.kind)"
          >
            {{ openRequests.has(item.kind) ? item.done : item.label }}
          </ZButton>
        </div>
        <p v-if="openRequests.size" class="text-center text-sm text-muted" role="status">
          Quán đã nhận yêu cầu, nhân viên sẽ tới bàn của bạn.
        </p>
        <ZAlert v-if="lockedForEdit" color="warning" icon="i-lucide-info" description="Đơn đã vào bếp nên không tự sửa được nữa. Cần đổi món, nhờ nhân viên giúp nhé." />
      </div>

      <ZAlert v-if="connectionLost" color="warning" title="Mất kết nối" description="Đang thử lại. Trạng thái bên dưới có thể chưa mới nhất." />
      <ZAlert
        v-if="order.status === 'CANCELLED'"
        color="error"
        title="Quán đã hủy đơn này"
        description="Nếu bạn đã chuyển tiền, vui lòng liên hệ quán để được hoàn lại."
      />

      <OrderPaymentPanel
        v-if="order.paymentMethod === 'BANK_QR' && order.status === 'AWAITING_PAYMENT' && order.paymentStatus === 'PENDING'"
        :qr="order.qr"
        :total-vnd="order.totalVnd"
        :order-label="callNumber"
        :repaying="repaying"
        @repay="repay"
        @expired="refresh"
      />
      <ZAlert
        v-if="order.paymentMethod === 'BANK_QR' && ['REVIEW_REQUIRED', 'REFUND_DUE', 'REFUNDED'].includes(order.paymentStatus)"
        color="info"
        :title="order.paymentStatus === 'REVIEW_REQUIRED' ? 'Cửa hàng đang đối soát thanh toán' : 'Cửa hàng đang xử lý hoàn tiền'"
        description="Nếu bạn đã chuyển khoản, đừng chuyển lại. Vui lòng liên hệ cửa hàng để được hỗ trợ."
      />
      <ZAlert v-if="order.paymentStatus === 'PAID'" color="success" title="Đã thanh toán" description="Cửa hàng đã nhận được thanh toán của bạn." />

      <ZCard variant="flat" padding="md" title="Tiến độ đơn hàng">
        <OrderTimeline :steps="steps" :cups-done="order.cupsDone" :cups-total="order.cupsTotal" />
      </ZCard>

      <ZCard variant="flat" padding="md">
        <dl class="flex flex-col gap-2 text-sm">
          <div class="flex justify-between gap-4">
            <dt class="text-muted">
              Nhận món
            </dt>
            <dd class="text-end text-default">
              {{ fulfillmentSummary(order) }}
            </dd>
          </div>
          <div class="flex justify-between gap-4">
            <dt class="text-muted">
              Thanh toán
            </dt>
            <dd class="text-end text-default">
              {{ atTable && order.paymentMethod === 'PAY_ON_RECEIPT' && order.paymentStatus === 'UNPAID' ? 'Trả sau, khi dùng xong' : customerPaymentLabel(order.paymentMethod, order.paymentStatus) }}
            </dd>
          </div>
          <div v-if="order.customerName || order.phoneMasked" class="flex justify-between gap-4">
            <dt class="text-muted">
              Người nhận
            </dt>
            <dd class="break-words text-end text-default">
              {{ order.customerName }}<template v-if="order.phoneMasked"> · <span class="font-mono">{{ order.phoneMasked }}</span></template>
            </dd>
          </div>
        </dl>
      </ZCard>

      <ZCard variant="flat" padding="md">
        <ul class="flex flex-col gap-3">
          <li v-for="(item, index) in order.items" :key="index" class="flex items-start justify-between gap-3">
            <div class="min-w-0">
              <p class="break-words font-medium text-default">
                {{ item.quantity }} × {{ item.name }}
              </p>
              <p v-if="item.options.length" class="break-words text-sm text-muted">
                {{ item.options.map(option => option.name).join(' · ') }}
              </p>
              <p v-if="item.note" class="break-words text-sm text-muted">
                Ghi chú: {{ item.note }}
              </p>
            </div>
            <p class="shrink-0 font-mono text-sm text-default">
              {{ formatVnd(item.lineTotalVnd) }}
            </p>
          </li>
        </ul>
        <dl class="mt-4 flex flex-col gap-1 border-t border-default pt-3 text-sm">
          <div class="flex justify-between">
            <dt class="text-muted">
              Tạm tính
            </dt>
            <dd class="font-mono">
              {{ formatVnd(order.subtotalVnd) }}
            </dd>
          </div>
          <div v-if="order.fulfillmentType === 'DELIVERY'" class="flex justify-between">
            <dt class="text-muted">
              Phí giao
            </dt>
            <dd class="font-mono">
              {{ formatVnd(order.deliveryFeeVnd) }}
            </dd>
          </div>
          <div class="flex justify-between text-base font-semibold">
            <dt>Tổng cộng</dt>
            <dd class="font-mono">
              {{ formatVnd(order.totalVnd) }}
            </dd>
          </div>
        </dl>
      </ZCard>

      <ZCard v-if="!atTable" variant="flat" padding="md">
        <AppCopyField :value="`${origin}/o/${token}`" label="Link theo dõi đơn" />
        <p class="mt-2 text-[13px] text-muted">
          Lưu link này để xem lại đơn bất cứ lúc nào. Đừng chia sẻ cho người lạ.
        </p>
      </ZCard>

      <div v-if="order.canGuestCancel" class="flex flex-col gap-2">
        <ZButton variant="secondary" size="lg" block icon="i-lucide-pencil" @click="cancelIntent = 'edit'">
          Sửa đơn
        </ZButton>
        <ZButton variant="ghost" size="lg" block @click="cancelIntent = 'cancel'">
          Hủy đơn
        </ZButton>
      </div>

      <ZButton v-if="!atTable" :to="backToMenu" variant="secondary" block icon="i-lucide-plus">
        Đặt thêm món
      </ZButton>

      <ZSheet
        v-model:open="cancelOpen"
        :title="cancelIntent === 'edit' ? `Sửa đơn ${callNumber}?` : `Hủy đơn ${callNumber}?`"
        description="Bếp chưa làm món của đơn này."
      >
        <p class="text-default">
          {{ cancelIntent === 'edit'
            ? 'Đơn này sẽ được hủy và các món được nạp lại vào giỏ để bạn sửa rồi đặt lại.'
            : 'Đơn này sẽ được hủy và bếp sẽ không làm món.' }}
        </p>
        <p v-if="order.paymentMethod === 'BANK_QR'" class="mt-2 text-sm text-muted">
          Nếu bạn đã chuyển khoản, đừng hủy: hãy báo nhân viên để được hỗ trợ.
        </p>
        <template #footer>
          <div class="flex flex-col gap-2">
            <ZButton variant="destructive" size="lg" block :loading="cancelling" :disabled="cancelling" @click="confirmCancel">
              {{ cancelIntent === 'edit' ? 'Hủy và sửa đơn' : 'Xác nhận hủy' }}
            </ZButton>
            <ZButton variant="secondary" size="lg" block :disabled="cancelling" @click="cancelIntent = null">
              Giữ đơn
            </ZButton>
          </div>
        </template>
      </ZSheet>
    </template>
  </main>
</template>
