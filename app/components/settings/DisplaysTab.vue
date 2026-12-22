<script setup lang="ts">
import { DISPLAY_KIND_LABELS, type DisplayKind } from '#shared/schemas/displays'
import type { DisplayLinkDTO, DisplayLinkWithUrl } from '#shared/types/displays'
import type { StoreDetail } from '#shared/types/identity'
import { formatDateTime } from '~/utils/order-view'
import { qrDataUrl } from '~/utils/qr'
import { formatAge } from '~/utils/time-ago'

// Link riêng cho TV: mở trên trình duyệt TV là xem được, không cần đăng nhập. Chỉ chủ quán tạo và thu hồi.
// Link (có mã) chỉ hiện một lần lúc tạo, như mã QR bàn; mất thì tạo link mới rồi thu hồi link cũ.
const props = defineProps<{ store: StoreDetail }>()

const api = useApi()
const toast = useToast()
const config = useRuntimeConfig()
const links = shallowRef<DisplayLinkDTO[]>([])
const status = shallowRef<'pending' | 'success' | 'error'>('pending')
const creating = shallowRef<DisplayKind | null>(null)
const busyId = shallowRef<string | null>(null)
const created = shallowRef<DisplayLinkWithUrl | null>(null)
const createdQr = shallowRef('')
const sheetOpen = computed({
  get: () => created.value !== null,
  set: (value: boolean) => {
    if (!value) created.value = null
  },
})
const baseUrl = computed(() => `/api/stores/${props.store.id}/displays`)
const loginTvUrl = computed(() => `${config.public.appBaseUrl}/tv`)
const KIND_HINT: Record<DisplayKind, string> = {
  KITCHEN: 'Ba cột Chờ làm, Đang làm, Xong như màn bếp. Không hiện tên hay SĐT khách.',
  MENU: 'Thực đơn, đơn của các bàn đang làm tới đâu, và mã QR xem thực đơn.',
}

async function load() {
  status.value = 'pending'
  try {
    links.value = await api<DisplayLinkDTO[]>(baseUrl.value)
    status.value = 'success'
  }
  catch {
    status.value = 'error'
  }
}
void load()

watch(created, async (link) => {
  createdQr.value = ''
  if (link) createdQr.value = await qrDataUrl(link.url).catch(() => '')
})

async function create(kind: DisplayKind) {
  if (creating.value) return
  creating.value = kind
  try {
    const link = await api<DisplayLinkWithUrl>(baseUrl.value, { method: 'POST', body: { kind } })
    links.value = [{ id: link.id, kind: link.kind, name: link.name, createdAt: link.createdAt, lastSeenAt: link.lastSeenAt }, ...links.value]
    created.value = link
  }
  catch (err) {
    toast.add({ color: 'error', title: extractApiError(err).message })
  }
  finally {
    creating.value = null
  }
}

async function revoke(link: DisplayLinkDTO) {
  if (!window.confirm(`TV đang mở "${link.name}" sẽ thôi hiện ngay. Thu hồi link này?`)) return
  busyId.value = link.id
  try {
    await api(`${baseUrl.value}/${link.id}/revoke`, { method: 'POST' })
    links.value = links.value.filter(item => item.id !== link.id)
    toast.add({ color: 'success', title: 'Đã thu hồi link TV' })
  }
  catch (err) {
    toast.add({ color: 'error', title: extractApiError(err).message })
  }
  finally {
    busyId.value = null
  }
}
</script>

<template>
  <div class="flex flex-col gap-6">
    <ZCard title="Màn hình TV" description="Tạo link riêng cho từng TV. Mở link trên trình duyệt của TV là xem được, không cần đăng nhập. Link chỉ hiện một lần lúc tạo." padding="lg">
      <div class="flex flex-col gap-4">
        <div class="grid gap-3 sm:grid-cols-2">
          <div v-for="kind in (['KITCHEN', 'MENU'] as const)" :key="kind" class="flex flex-col gap-2 rounded-md p-3 ring-1 ring-default">
            <p class="font-medium text-default">{{ DISPLAY_KIND_LABELS[kind] }}</p>
            <p class="flex-1 text-sm text-muted">{{ KIND_HINT[kind] }}</p>
            <ZButton icon="i-lucide-plus" block :loading="creating === kind" :disabled="creating !== null" :data-testid="`create-display-${kind}`" @click="create(kind)">
              Tạo link {{ DISPLAY_KIND_LABELS[kind] }}
            </ZButton>
          </div>
        </div>

        <div v-if="status === 'pending' && links.length === 0" class="flex flex-col gap-3" aria-busy="true" aria-label="Đang tải link TV">
          <USkeleton v-for="i in 2" :key="i" class="h-14 w-full rounded-md" />
        </div>
        <ZAlert v-else-if="status === 'error'" color="error" title="Không tải được danh sách link TV">
          <template #actions>
            <ZButton variant="secondary" size="sm" icon="i-lucide-refresh-cw" @click="load">Thử lại</ZButton>
          </template>
        </ZAlert>
        <p v-else-if="links.length === 0" class="text-sm text-muted">Chưa có link TV nào.</p>
        <ul v-else class="flex flex-col gap-3" aria-label="Link TV đang dùng" data-testid="display-links">
          <li v-for="link in links" :key="link.id" class="flex flex-wrap items-center justify-between gap-3 rounded-md p-3 ring-1 ring-default">
            <div class="min-w-0">
              <p class="break-words font-medium text-default">{{ link.name }}</p>
              <p class="text-sm text-muted">
                Tạo {{ formatDateTime(link.createdAt) }} · {{ link.lastSeenAt ? `TV mở lần cuối ${formatAge(link.lastSeenAt).toLowerCase()}` : 'Chưa có TV nào mở' }}
              </p>
            </div>
            <ZButton variant="ghost" size="sm" icon="i-lucide-ban" :loading="busyId === link.id" :aria-label="`Thu hồi ${link.name}`" @click="revoke(link)">
              Thu hồi
            </ZButton>
          </li>
        </ul>

        <p class="text-sm text-muted">
          Không muốn dùng link? Đăng nhập tài khoản nhân viên trên trình duyệt TV rồi mở <span class="font-mono">{{ loginTvUrl }}</span> để xem màn bếp.
        </p>
      </div>
    </ZCard>

    <ZSheet v-model:open="sheetOpen" :title="created ? `Link ${created.name}` : 'Link TV'" description="Link này chỉ hiện một lần. Mở ngay trên TV, hoặc lưu lại ở nơi an toàn.">
      <div v-if="created" class="flex flex-col items-center gap-4">
        <img v-if="createdQr" :src="createdQr" :alt="`Mã QR ${created.name}`" width="224" height="224" class="size-56 rounded-md bg-white p-2">
        <USkeleton v-else class="size-56 rounded-md" aria-label="Đang tạo mã QR" />
        <p class="text-center text-sm text-muted">TV có camera hoặc điện thoại nối TV: quét mã. Không thì gõ link vào trình duyệt của TV.</p>
        <AppCopyField :value="created.url" label="Link TV" class="w-full" />
      </div>
      <template #footer>
        <ZButton v-if="created" block icon="i-lucide-external-link" :to="created.url" target="_blank" variant="secondary">
          Mở thử trên máy này
        </ZButton>
      </template>
    </ZSheet>
  </div>
</template>
