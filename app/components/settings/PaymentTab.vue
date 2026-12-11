<script setup lang="ts">
import { PAYMENT_STEP_TITLES, TRANSFER_STATUS_TITLES } from '~/utils/payment-readiness'
const props = defineProps<{ storeId: string, orgId: string }>()

const { account, manualEnabled, integration, check, loading, loadFailed, busy, fieldErrors, generatedSecret, load, runCheck, confirm, setManual, start, link, saveSecret, regenerateSecret, activate, setAuthMode }
  = usePaymentSetup({ storeId: () => props.storeId, orgId: () => props.orgId })
const readiness = computed(() => paymentReadiness(account.value, integration.value))
const status = computed(() => transferStatus(account.value, integration.value, manualEnabled.value))

// The first valid webhook proves the credentials work, so bank transfer is switched on without another tap.
watch(() => readiness.value.step, (step) => {
  if (step === 'ACTIVATE' && integration.value?.environment === 'live') activate()
})

const POLL_MS = 5000
let poller: ReturnType<typeof setInterval> | undefined
onMounted(() => {
  load()
  poller = setInterval(() => {
    if (readiness.value.step === 'WAIT_WEBHOOK' && !document.hidden) load()
  }, POLL_MS)
})
onBeforeUnmount(() => clearInterval(poller))
watch(() => [props.storeId, props.orgId], load)
</script>

<template>
  <div class="flex flex-col gap-6">
    <div v-if="loading && !account && !integration" class="flex flex-col gap-4" aria-busy="true" aria-label="Đang tải thanh toán">
      <USkeleton v-for="i in 2" :key="i" class="h-40 w-full rounded-md" />
    </div>

    <ZAlert v-else-if="loadFailed" color="error" title="Không tải được cài đặt thanh toán">
      <template #actions>
        <ZButton variant="secondary" size="sm" icon="i-lucide-refresh-cw" @click="load()">
          Thử lại
        </ZButton>
      </template>
    </ZAlert>

    <template v-else>
      <ZAlert :color="status === 'OFF' ? 'info' : 'success'" :title="status === 'OFF' ? PAYMENT_STEP_TITLES[readiness.step] : TRANSFER_STATUS_TITLES[status]" />
      <SettingsPaymentAccountCard
        :account="account"
        :check="check"
        :busy="busy"
        :field-errors="fieldErrors"
        :manual-enabled="manualEnabled"
        @check="runCheck"
        @confirm="confirm"
        @manual="setManual"
      />
      <SettingsSepayCard
        :integration="integration"
        :step="readiness.step"
        :busy="busy"
        :secret="generatedSecret"
        @start="start"
        @regenerate="regenerateSecret"
        @save-secret="saveSecret"
        @auth-mode="setAuthMode"
        @link="link"
        @activate="activate"
        @refresh="load"
      />
    </template>
  </div>
</template>
