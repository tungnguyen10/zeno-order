<script setup lang="ts">
import { newLineFromProduct } from '~/utils/cart-storage'
import { cartQuantityByProduct, plainLineOf } from '~/utils/menu-cart'
import { takePendingReorder } from '~/utils/pending-reorder'
import { groupByCategory } from '#shared/menu-groups'
import { filterProducts, shouldShowSearch } from '#shared/menu-search'
import { tableTokenFromQuery } from '#shared/fulfillment-query'
import { describeOpenState, evaluateOpen } from '#shared/store-hours'
import type { PublicFulfillment, PublicMenu, PublicProduct } from '#shared/types/catalog'

const route = useRoute()
const toast = useToast()
const slug = computed(() => String(route.params.slug ?? '').toLowerCase())

const { data: menu, error, refresh } = await useFetch<PublicMenu>(
  () => `/api/public/stores/${encodeURIComponent(slug.value)}/menu`,
)
if (error.value?.statusCode === 404) throw createError({ statusCode: 404, statusMessage: 'Not Found', fatal: true })

const tableToken = computed(() => tableTokenFromQuery(route.query.t))
const { data: fulfillment, refresh: refreshFulfillment, clear: clearFulfillment } = await useFetch<PublicFulfillment | null>(
  () => `/api/public/stores/${encodeURIComponent(slug.value)}/fulfillment`,
  {
    query: computed(() => tableToken.value === undefined ? {} : { t: tableToken.value }),
    default: () => null,
    watch: false,
  },
)

watch([slug, tableToken], async () => {
  clearFulfillment()
  await refreshFulfillment()
})

useSeoMeta({
  title: () => menu.value?.store.name ?? 'Thực đơn',
  description: () => `Xem thực đơn và đặt món tại ${menu.value?.store.name ?? 'quán'}.`,
})

const cart = useCart(slug)
const checkoutOpen = ref(false)
const query = ref('')
const sheetOpen = ref(false)
const sheetProduct = ref<PublicProduct | null>(null)
// Re-evaluate opening hours on the device so the store flips open/closed at the exact boundary without a refetch.
const nowMs = ref(Date.now())
let clock: ReturnType<typeof setInterval> | undefined
onMounted(() => { clock = setInterval(() => { nowMs.value = Date.now() }, 30_000) })
onBeforeUnmount(() => clearInterval(clock))

const openState = computed(() => {
  const store = menu.value?.store
  if (!store) return null
  const pausedUntil = store.pausedUntil ? new Date(store.pausedUntil) : null
  return evaluateOpen(store.openingHours, pausedUntil, new Date(nowMs.value))
})
const openNow = computed(() => openState.value?.open ?? true)
const canOrder = computed(() => (menu.value?.store.isAcceptingOrders ?? false) && openNow.value)
const closedByHours = computed(() => (menu.value?.store.isAcceptingOrders ?? false) && !openNow.value)
const closedHint = computed(() => (openState.value ? describeOpenState(openState.value, new Date(nowMs.value)) : null))
const tableLabel = computed(() => fulfillment.value?.table?.displayName ?? null)
const tableInvalid = computed(() => fulfillment.value?.tableError === 'INVALID_TABLE')
const showSearch = computed(() => shouldShowSearch(menu.value?.products.length ?? 0))
const visibleProducts = computed(() => menu.value ? filterProducts(menu.value.products, query.value) : [])
const sections = computed(() => menu.value ? groupByCategory(menu.value.categories, visibleProducts.value) : [])
const chipItems = computed(() => sections.value.map(section => ({
  id: section.id,
  name: section.name,
  imageUrl: menu.value?.categories.find(category => category.id === section.id)?.imageUrl ?? null,
})))
watch(slug, () => {
  sheetOpen.value = false
  checkoutOpen.value = false
  sheetProduct.value = null
})
const searching = computed(() => query.value.trim().length > 0)

// Thanh danh mục sáng theo phần khách đang xem, không chỉ khi bấm.
const sectionIds = computed(() => sections.value.map(section => `cat-${section.id ?? 'other'}`))
const spy = useScrollSpy(sectionIds)
const activeChip = computed(() => {
  const id = spy.active.value
  if (!id) return undefined
  const key = id.slice('cat-'.length)
  return key === 'other' ? null : key
})

function scrollToSection(id: string | null) {
  const target = `cat-${id ?? 'other'}`
  spy.pick(target)
  document.getElementById(target)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

const inCart = computed(() => cartQuantityByProduct(cart.ready.value ? cart.lines.value : []))

// Màn rộng (iPad ngang, máy tính): danh mục thành cột dọc bên trái, giỏ hàng thành panel bên phải có nút đặt món.
// Chỉ mount khi đủ rộng để không lặp nội dung (và tên nút) trên điện thoại.
const wide = ref(false)
let wideQuery: MediaQueryList | undefined
const onWideChange = () => { wide.value = wideQuery?.matches ?? false }
onMounted(() => {
  wideQuery = window.matchMedia('(min-width: 1024px)')
  onWideChange()
  wideQuery.addEventListener('change', onWideChange)
})
onBeforeUnmount(() => wideQuery?.removeEventListener('change', onWideChange))
const showChips = computed(() => chipItems.value.length > 1)
const rail = computed(() => wide.value && showChips.value)

function onAdd(product: PublicProduct) {
  if (!product.isAvailable || !canOrder.value) return
  if (product.optionGroups.length === 0) {
    // Không hiện thông báo "Đã thêm": thẻ món đổi thành bộ − 1 + và thanh giỏ nảy nhẹ là đủ.
    cart.add(newLineFromProduct(product, { optionValueIds: [], quantity: 1 }))
    return
  }
  sheetProduct.value = product
  sheetOpen.value = true
}

function onSheetAdd(payload: { valueIds: string[], quantity: number, note?: string }) {
  const product = sheetProduct.value
  if (!product) return
  cart.add(newLineFromProduct(product, { optionValueIds: payload.valueIds, quantity: payload.quantity, note: payload.note }))
  sheetOpen.value = false
}

function onDecrement(product: PublicProduct) {
  const line = plainLineOf(cart.lines.value, product.id)
  if (line) cart.setQuantity(line.lineId, line.quantity - 1)
}
watch([() => menu.value?.products, () => cart.ready.value], ([products, ready]) => {
  if (products && ready) cart.reconcile(products)
}, { immediate: true })

// "Sửa đơn" từ trang theo dõi: đơn cũ đã hủy, nạp lại các món vào giỏ theo giá hiện tại rồi mở checkout.
const reorder = useReorder(slug)
watch([() => menu.value?.products, () => cart.ready.value], ([products, ready]) => {
  if (!import.meta.client || !products || !ready) return
  const pending = takePendingReorder(sessionStorage, slug.value)
  if (pending && reorder.apply(pending, products, 'edit') && canOrder.value) checkoutOpen.value = true
}, { immediate: true })

async function refreshAll() {
  // Checkout errors describe current server state; bypass the public menu cache before reconciling.
  await Promise.all([
    $fetch<PublicMenu>(`/api/public/stores/${encodeURIComponent(slug.value)}/menu`, {
      query: { refresh: Date.now() },
      cache: 'no-store',
    }).then((fresh) => { menu.value = fresh }).catch(() => {
      toast.add({ color: 'warning', title: 'Chưa tải được thực đơn mới', description: 'Kiểm tra kết nối rồi thử lại.' })
    }),
    refreshFulfillment(),
  ])
}
</script>

<template>
  <div
    class="mx-auto w-full max-w-2xl px-4 pb-28 pt-[calc(1.25rem+env(safe-area-inset-top))] lg:grid lg:max-w-7xl lg:items-start lg:gap-6 lg:pb-10"
    :class="rail ? 'lg:grid-cols-[10.5rem_minmax(0,1fr)_20rem] xl:grid-cols-[12rem_minmax(0,1fr)_22rem]' : 'lg:grid-cols-[minmax(0,1fr)_20rem] xl:grid-cols-[minmax(0,1fr)_22rem]'"
  >
    <!-- Cột hai bên kéo hết chiều cao hàng (self-stretch): nếu không, `sticky` bên trong không có chỗ để bám khi cuộn. -->
    <div v-if="menu && !error && rail" class="hidden pt-1 lg:block lg:self-stretch">
      <MenuCategoryChips vertical :items="chipItems" :active="activeChip" @select="scrollToSection" />
    </div>
    <div class="@container flex min-h-dvh min-w-0 flex-col gap-5">
    <ZAlert v-if="error" color="error" title="Không tải được menu">
      <template #actions>
        <ZButton variant="secondary" size="sm" icon="i-lucide-refresh-cw" @click="refresh()">Thử lại</ZButton>
      </template>
    </ZAlert>

    <template v-else-if="menu">
      <MenuStoreHeader :name="menu.store.name" :is-accepting-orders="menu.store.isAcceptingOrders" :modes="menu.modes" :table-label="tableLabel" />
      <ZAlert v-if="tableInvalid" color="warning" title="Mã QR không hợp lệ hoặc đã bị thu hồi" description="Bạn vẫn xem được menu nhưng chưa gắn với bàn nào. Hãy quét lại mã QR trên bàn hoặc hỏi nhân viên." />
      <ZAlert v-if="!menu.store.isAcceptingOrders" color="warning" title="Quán đang tạm nghỉ" description="Bạn vẫn xem được menu, nhưng chưa đặt món được lúc này." />
      <ZAlert v-else-if="closedByHours" color="warning" title="Quán đang đóng cửa" :description="closedHint ?? 'Bạn vẫn xem được menu, nhưng chưa đặt món được lúc này.'" />
      <OrderRecentOrders :slug="slug" :products="menu.products" :can-order="canOrder" @reordered="checkoutOpen = true" />
      <ZInput v-if="showSearch" v-model="query" type="search" icon="i-lucide-search" placeholder="Tìm món" aria-label="Tìm món" autocomplete="off" />

      <AppEmptyState v-if="menu.products.length === 0" icon="i-lucide-coffee" title="Menu đang được cập nhật" description="Quán đang thêm món. Bạn quay lại sau ít phút nhé." />
      <AppEmptyState v-else-if="searching && sections.length === 0" icon="i-lucide-search-x" title="Không tìm thấy món" description="Thử gõ từ khoá khác, không cần dấu." />

      <MenuCategoryChips v-if="showChips && !rail" :items="chipItems" :active="activeChip" @select="scrollToSection" />
      <section v-for="section in sections" :id="`cat-${section.id ?? 'other'}`" :key="section.id ?? 'other'" class="flex scroll-mt-16 flex-col gap-3">
        <h2 class="text-h3 text-default">{{ section.name }}</h2>
        <!-- Số cột món theo bề ngang của cột menu (không theo cả màn), vì cột danh mục và giỏ hàng chiếm chỗ ở màn rộng. -->
        <ul class="grid grid-cols-1 gap-2 @lg:grid-cols-2 @lg:gap-3 @5xl:grid-cols-3">
          <MenuProductCard v-for="product in section.products" :key="product.id" :product="product" :can-order="canOrder" :in-cart="inCart.get(product.id) ?? 0" @add="onAdd" @decrement="onDecrement" />
        </ul>
      </section>

      <MenuProductSheet v-model:open="sheetOpen" :product="sheetProduct" :can-order="canOrder" @add="onSheetAdd" />
      <OrderCartBar v-if="!wide" :key="`bar-${slug}`" :slug="slug" @open="checkoutOpen = true" />
      <OrderCheckoutSheet
        :key="`checkout-${slug}`"
        v-model:open="checkoutOpen"
        :slug="slug"
        :store-name="menu.store.name"
        :bank-qr-enabled="menu.bankQrEnabled ?? false"
        :accepting-orders="canOrder"
        :dine-in-enabled="fulfillment?.modes.dineIn ?? menu.modes.dineIn"
        :pickup-enabled="fulfillment?.modes.pickup ?? menu.modes.pickup"
        :delivery-enabled="fulfillment?.modes.delivery.available ?? menu.modes.delivery.available"
        :delivery-zones="fulfillment?.deliveryZones ?? []"
        :table-token="fulfillment?.table ? (tableToken ?? null) : null"
        :table-label="tableLabel"
        @refresh="refreshAll"
      />
    </template>
    </div>
    <div v-if="menu && !error && wide" class="hidden lg:block lg:self-stretch">
      <OrderCartPanel :key="`panel-${slug}`" :slug="slug" @open="checkoutOpen = true" />
    </div>
  </div>
</template>
