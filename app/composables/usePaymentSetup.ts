import type { MaybeRefOrGetter } from 'vue'
import type { PaymentAccountCheck, PaymentAccountDto, SepayIntegrationDto } from '#shared/types/payment'

export interface PaymentAccountDraft {
  bankCode: string
  accountNumber: string
  accountHolder: string
  vaNumber: string | null
}

type Busy = 'check' | 'confirm' | 'connect' | 'secret' | 'link' | 'activate' | 'authmode' | 'manual'
type AccountsResponse = { account: PaymentAccountDto | null, manualTransferEnabled: boolean }

function randomSecret(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
}

export function usePaymentSetup(ids: { storeId: MaybeRefOrGetter<string>, orgId: MaybeRefOrGetter<string> }) {
  const api = useApi()
  const toast = useToast()

  const account = ref<PaymentAccountDto | null>(null)
  const manualEnabled = shallowRef(false)
  const integration = ref<SepayIntegrationDto | null>(null)
  const check = ref<PaymentAccountCheck | null>(null)
  const loading = ref(true)
  const loadFailed = ref(false)
  const busy = ref<Busy | null>(null)
  const fieldErrors = ref<Record<string, string>>({})
  // Held only in memory: the server never returns a saved secret, so it is lost on reload.
  const generatedSecret = shallowRef<string | null>(null)

  const storePath = () => `/api/stores/${toValue(ids.storeId)}/payment-accounts`
  const orgPath = () => `/api/organizations/${toValue(ids.orgId)}/sepay-integrations`

  async function reloadAccount() {
    const res = await api<AccountsResponse>(storePath())
    account.value = res.account
    manualEnabled.value = res.manualTransferEnabled
  }

  let loadVersion = 0
  async function load() {
    if (busy.value) return
    const version = ++loadVersion
    const store = storePath()
    const org = orgPath()
    loading.value = true
    loadFailed.value = false
    try {
      const [accountRes, integrationRes] = await Promise.all([
        api<AccountsResponse>(store),
        api<{ integrations: SepayIntegrationDto[] }>(org),
      ])
      if (version !== loadVersion || store !== storePath() || org !== orgPath()) return
      account.value = accountRes.account
      manualEnabled.value = accountRes.manualTransferEnabled
      integration.value = integrationRes.integrations.find(i => i.environment === 'live') ?? null
      check.value = null
    }
    catch {
      if (version === loadVersion) loadFailed.value = true
    }
    finally {
      if (version === loadVersion) loading.value = false
    }
  }

  async function guarded(kind: Busy, action: () => Promise<void>, success?: string): Promise<boolean> {
    if (busy.value || loading.value) return false
    busy.value = kind
    fieldErrors.value = {}
    try {
      await action()
      if (success) toast.add({ color: 'success', title: success })
      return true
    }
    catch (err) {
      const apiError = extractApiError(err)
      if (apiError.code === 'VALIDATION_FAILED' && Array.isArray(apiError.details)) {
        fieldErrors.value = Object.fromEntries((apiError.details as { path: string, message: string }[]).map(d => [d.path, d.message]))
      }
      toast.add({ color: 'error', title: apiError.message })
      return false
    }
    finally {
      busy.value = null
    }
  }

  const runCheck = (draft: PaymentAccountDraft) => guarded('check', async () => {
    check.value = null
    const saved = account.value
      ? await api<PaymentAccountDto>(`${storePath()}/${account.value.id}`, { method: 'PATCH', body: draft })
      : await api<PaymentAccountDto>(storePath(), { method: 'POST', body: draft })
    account.value = saved
    check.value = await api<PaymentAccountCheck>(`${storePath()}/${saved.id}/check`, { method: 'POST' })
  })

  function confirm() {
    const current = account.value
    const revision = check.value?.revision
    if (!current || !check.value?.ok || !revision) return Promise.resolve(false)
    return guarded('confirm', async () => {
      account.value = await api<PaymentAccountDto>(`${storePath()}/${current.id}/confirm-qr`, { method: 'POST', body: { revision } })
      check.value = null
      manualEnabled.value = true
    }, 'Đã xác nhận tài khoản nhận tiền')
  }

  const setManual = (on: boolean) => guarded('manual', async () => {
    const store = await api<{ manualTransferEnabled: boolean }>(`/api/stores/${toValue(ids.storeId)}`, { method: 'PATCH', body: { manualTransferEnabled: on } })
    manualEnabled.value = store.manualTransferEnabled
  })

  const connect = () => guarded('connect', async () => {
    integration.value = await api<SepayIntegrationDto>(orgPath(), { method: 'POST', body: {} })
  })

  const link = () => guarded('link', async () => {
    if (!integration.value || !account.value) return
    integration.value = await api<SepayIntegrationDto>(`${orgPath()}/${integration.value.id}/accounts`, {
      method: 'POST',
      body: { paymentAccountId: account.value.id },
    })
    await reloadAccount()
  })

  async function putSecret(input: { hmacSecret: string, apiToken?: string }) {
    if (!integration.value) return
    integration.value = await api<SepayIntegrationDto>(`${orgPath()}/${integration.value.id}/secret`, { method: 'PUT', body: input })
    const current = account.value
    if (current && !integration.value.accountIds.includes(current.id)) {
      integration.value = await api<SepayIntegrationDto>(`${orgPath()}/${integration.value.id}/accounts`, {
        method: 'POST',
        body: { paymentAccountId: current.id },
      })
      await reloadAccount()
    }
  }

  const saveSecret = (input: { hmacSecret: string, apiToken?: string }) => guarded('secret', async () => {
    await putSecret(input)
    generatedSecret.value = null
  }, 'Đã lưu Secret Key')

  const start = () => guarded('connect', async () => {
    if (!integration.value) integration.value = await api<SepayIntegrationDto>(orgPath(), { method: 'POST', body: {} })
    const secret = randomSecret()
    await putSecret({ hmacSecret: secret })
    generatedSecret.value = secret
  })

  const regenerateSecret = () => guarded('secret', async () => {
    const secret = randomSecret()
    await putSecret({ hmacSecret: secret })
    generatedSecret.value = secret
  }, 'Đã tạo Secret mới')

  const setAuthMode = (mode: 'HMAC' | 'APIKEY') => guarded('authmode', async () => {
    if (!integration.value) return
    await api(`${orgPath()}/${integration.value.id}/webhook-auth-mode`, { method: 'PUT', body: { mode } })
    integration.value = await api<SepayIntegrationDto>(`${orgPath()}/${integration.value.id}`)
    await reloadAccount()
  }, 'Đã đổi xác thực; gửi webhook thử để xác minh lại')

  const activate = () => guarded('activate', async () => {
    if (!integration.value) return
    integration.value = await api<SepayIntegrationDto>(`${orgPath()}/${integration.value.id}/activate`, { method: 'POST' })
    generatedSecret.value = null
    await reloadAccount()
  }, 'Đã bật nhận chuyển khoản')

  return { account, manualEnabled, integration, check, loading, loadFailed, busy, fieldErrors, generatedSecret, load, runCheck, confirm, setManual, connect, start, link, saveSecret, regenerateSecret, activate, setAuthMode }
}
