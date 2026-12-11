<script setup lang="ts">
import type { SepayIntegrationDto } from '#shared/types/payment'
import type { PaymentStep } from '~/utils/payment-readiness'

const props = defineProps<{
  integration: SepayIntegrationDto | null
  step: PaymentStep
  busy: string | null
  secret: string | null
}>()
const emit = defineEmits<{
  'auth-mode': [mode: 'HMAC' | 'APIKEY']
  'start': []
  'regenerate': []
  'save-secret': [input: { hmacSecret: string, apiToken?: string }]
  'link': []
  'activate': []
  'refresh': []
}>()

const hmacSecret = shallowRef('')
const apiToken = shallowRef('')
const editing = shallowRef(false)

// Secrets must not linger in the DOM: clear the fields as soon as the server confirms a save.
watch(() => props.integration?.secretUpdatedAt, () => {
  hmacSecret.value = ''
  apiToken.value = ''
  editing.value = false
})

const accountReady = computed(() => props.step !== 'ACCOUNT' && props.step !== 'CONFIRM_QR')
const showSecretForm = computed(() => !!props.integration && (!props.integration.hasSecret || editing.value))
const authLabel = computed(() => props.integration?.webhookAuthMode === 'APIKEY' ? 'API Key' : 'HMAC-SHA256')

function saveSecret() {
  const secret = hmacSecret.value.trim()
  if (!secret || props.busy) return
  const token = apiToken.value.trim()
  emit('save-secret', token ? { hmacSecret: secret, apiToken: token } : { hmacSecret: secret })
}
</script>

<template>
  <ZCard title="Tự động xác nhận (SePay, tuỳ chọn)" description="SePay báo về khi khách chuyển khoản; đơn tự chuyển sang đã thanh toán." padding="lg">
    <ZAlert v-if="!accountReady" color="info" title="Hoàn tất tài khoản nhận tiền trước" description="Kiểm tra tài khoản ở trên, sau đó quay lại đây để kết nối SePay." />

    <div v-else class="flex flex-col gap-4">
      <div v-if="!integration?.hasSecret" class="flex flex-col gap-4">
        <div class="flex flex-col gap-1.5">
          <p class="text-sm font-semibold text-default">
            Bạn cần chuẩn bị
          </p>
          <ul class="flex list-disc flex-col gap-1 ps-5 text-sm text-muted">
            <li>
              Một tài khoản SePay đã liên kết với ngân hàng ở trên.
              <a href="https://my.sepay.vn" target="_blank" rel="noopener noreferrer" class="text-primary underline">Đăng ký tại my.sepay.vn</a>
            </li>
            <li>Gói miễn phí có 50 giao dịch tiền vào mỗi tháng; vượt mức SePay sẽ tính phí.</li>
          </ul>
        </div>
        <p class="text-sm text-muted">
          Bấm nút bên dưới, ZENO tạo sẵn thông tin để bạn sao chép sang SePay.
        </p>
        <ZButton size="lg" block icon="i-lucide-plug-zap" :loading="busy === 'connect'" :disabled="busy !== null" @click="emit('start')">
          Bắt đầu kết nối
        </ZButton>
      </div>

      <template v-if="integration">
        <ZAlert v-if="integration.environment === 'test'" color="warning" title="SePay Test mode" description="Chỉ dùng thử nghiệm. Chuyển sang kết nối Live để nhận tiền khách." />
        <div class="flex flex-wrap items-center gap-2">
          <ZBadge status="info">{{ integration.environment === 'live' ? 'Live · Tiền thật' : 'Test · Thử nghiệm' }}</ZBadge>
          <ZBadge :status="integration.status === 'ACTIVE' ? 'success' : 'info'">
            {{ integration.status === 'ACTIVE' ? 'Đang hoạt động' : 'Đang thiết lập' }}
          </ZBadge>
          <ZBadge v-if="integration.hasSecret" status="success" icon="i-lucide-lock-keyhole">
            Đã lưu Secret Key
          </ZBadge>
        </div>

        <div v-if="integration.hasSecret && step !== 'READY'" class="flex flex-col gap-5 rounded-md p-4 ring ring-default" aria-label="Điền vào SePay">
          <div>
            <h3 class="text-h3 text-default">
              Điền vào SePay
            </h3>
            <p class="mt-1 text-sm text-muted">
              Mở <a href="https://my.sepay.vn" target="_blank" rel="noopener noreferrer" class="text-primary underline">my.sepay.vn</a> và làm 2 việc dưới đây. Chỉ cần sao chép và dán.
            </p>
          </div>

          <section class="flex flex-col gap-2">
            <p class="text-sm font-semibold text-default">
              Việc 1 · Cấu hình mã thanh toán (làm một lần)
            </p>
            <p class="text-sm text-muted">
              Vào <strong>Cấu hình công ty → Cấu hình chung → Cấu trúc mã thanh toán</strong> và điền:
            </p>
            <dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
              <dt class="text-muted">
                Tiền tố
              </dt>
              <dd class="font-mono font-semibold">
                ZO
              </dd>
              <dt class="text-muted">
                Độ dài hậu tố tối thiểu
              </dt>
              <dd class="font-mono font-semibold">
                8
              </dd>
              <dt class="text-muted">
                Độ dài hậu tố tối đa
              </dt>
              <dd class="font-mono font-semibold">
                8
              </dd>
              <dt class="text-muted">
                Loại ký tự
              </dt>
              <dd class="font-semibold">
                Số và chữ
              </dd>
            </dl>
          </section>

          <section class="flex flex-col gap-3">
            <p class="text-sm font-semibold text-default">
              Việc 2 · Thêm webhook
            </p>
            <p class="text-sm text-muted">
              Vào <strong>Tích hợp → Webhooks → Thêm webhook</strong>, chọn sự kiện <strong>Tiền vào</strong>, xác thực <strong>{{ authLabel }}</strong>, rồi dán:
            </p>
            <AppCopyField :value="integration.webhookUrl" label="URL webhook" />
            <AppCopyField v-if="secret" :value="secret" label="Secret (dán vào SePay)" />
            <div v-else class="flex flex-col items-start gap-2">
              <p class="text-sm text-muted">
                Secret đã được lưu nhưng không thể xem lại. Chưa dán vào SePay thì tạo lại để lấy Secret mới.
              </p>
              <ZButton variant="secondary" :loading="busy === 'secret'" :disabled="busy !== null" @click="emit('regenerate')">
                Tạo lại Secret
              </ZButton>
            </div>
          </section>
        </div>

        <details class="rounded-md ring ring-default">
          <summary class="flex min-h-11 cursor-pointer items-center px-4 text-sm font-medium text-muted">
            Cài đặt nâng cao
          </summary>
          <div class="flex flex-col gap-4 p-4 pt-2">
            <div class="flex flex-wrap items-center gap-2" aria-label="Xác thực webhook">
              <ZButton v-for="mode in (['HMAC', 'APIKEY'] as const)" :key="mode" class="min-h-11" :variant="(integration.webhookAuthMode ?? 'HMAC') === mode ? 'primary' : 'secondary'" :aria-pressed="(integration.webhookAuthMode ?? 'HMAC') === mode" :disabled="busy !== null" @click="emit('auth-mode', mode)">
                {{ mode === 'HMAC' ? 'HMAC-SHA256' : 'API Key' }}
              </ZButton>
            </div>
            <p class="text-sm text-muted">
              Đổi phương thức xác thực sẽ tạm dừng nhận đơn VietQR cho đến khi nhận webhook hợp lệ. API Key của webhook khác Token API đối soát.
            </p>
            <template v-if="showSecretForm">
              <p class="text-sm text-muted">
                Dùng Secret của riêng bạn (hoặc Secret do SePay tạo; SePay chỉ hiện đầy đủ một lần) và thêm Token API để đối soát giao dịch bị lỡ webhook.
              </p>
              <ZFormField :label="integration.webhookAuthMode === 'APIKEY' ? 'API Key webhook' : 'Secret Key (HMAC-SHA256)'" name="hmacSecret" required>
                <ZInput v-model="hmacSecret" type="password" size="lg" autocomplete="off" />
              </ZFormField>
              <ZFormField label="Token API đối soát (không bắt buộc)" name="apiToken" help="Dùng để đối soát giao dịch bị lỡ webhook.">
                <ZInput v-model="apiToken" type="password" size="lg" autocomplete="off" />
              </ZFormField>
              <ZButton size="lg" block :loading="busy === 'secret'" :disabled="hmacSecret.trim() === '' || busy !== null" @click="saveSecret">
                Lưu Secret
              </ZButton>
            </template>
            <ZButton v-else variant="ghost" class="self-start" @click="editing = true">
              Đổi Secret
            </ZButton>
          </div>
        </details>

        <ZAlert v-if="step === 'LINK_ACCOUNT'" color="info" title="Liên kết tài khoản với SePay">
          <template #actions>
            <ZButton size="sm" :loading="busy === 'link'" @click="emit('link')">
              Liên kết tài khoản
            </ZButton>
          </template>
        </ZAlert>

        <ZAlert
          v-if="step === 'WAIT_WEBHOOK'"
          color="info"
          title="Chờ giao dịch đầu tiên từ SePay"
          description="Dán xong bên SePay, chuyển khoản thử 2.000đ vào tài khoản đã liên kết (có thể quét mã QR kiểm tra ở trên). Trang tự cập nhật và tự bật nhận chuyển khoản khi SePay báo về."
        >
          <template #actions>
            <ZButton variant="secondary" size="sm" icon="i-lucide-refresh-cw" @click="emit('refresh')">
              Tải lại
            </ZButton>
          </template>
        </ZAlert>

        <ZButton v-if="step === 'ACTIVATE' && integration.environment === 'live'" size="lg" block icon="i-lucide-badge-check" :loading="busy === 'activate'" @click="emit('activate')">
          Bật nhận chuyển khoản
        </ZButton>

        <ZAlert v-if="step === 'READY'" color="success" title="Đang nhận chuyển khoản tự động" description="Khách chọn VietQR sẽ thấy mã đúng ngân hàng, số tiền và nội dung." />
      </template>
    </div>
  </ZCard>
</template>
