import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { usePaymentSetup } from '~/composables/usePaymentSetup'
const { api, toast } = vi.hoisted(() => ({ api: vi.fn(), toast: vi.fn() }))
mockNuxtImport('useApi', () => () => api)
mockNuxtImport('useToast', () => () => ({ add: toast }))
beforeEach(() => { api.mockReset(); toast.mockReset() })
const integration = { id: 'i1', environment: 'test' }
describe('payment setup orchestration', () => {
  it('ignores test integrations when loading real payment settings', async () => {
    api.mockResolvedValueOnce({ account: null }).mockResolvedValueOnce({ integrations: [integration] })
    const setup = usePaymentSetup({ storeId: 's1', orgId: 'o1' })
    await setup.load()
    expect(setup.integration.value).toBeNull()
  })
  it('serializes owner actions to avoid duplicate integration creation', async () => {
    api.mockResolvedValueOnce({ account: null }).mockResolvedValueOnce({ integrations: [] })
    const setup = usePaymentSetup({ storeId: 's1', orgId: 'o1' })
    await setup.load()
    let release!: (value: unknown) => void
    api.mockImplementationOnce(() => new Promise(resolve => { release = resolve }))
    const first = setup.connect()
    expect(await setup.connect()).toBe(false)
    expect(api).toHaveBeenCalledTimes(3)
    release({ id: 'live', environment: 'live' })
    await first
    expect(setup.busy.value).toBeNull()
  })
  it('does not leave an old check available when checking an edited account fails', async () => {
    api.mockResolvedValueOnce({ account: null }).mockResolvedValueOnce({ integrations: [] })
    const setup = usePaymentSetup({ storeId: 's1', orgId: 'o1' })
    await setup.load()
    setup.check.value = { ok: true, revision: 'revision-1', issues: [], warnings: [], preview: null }
    api.mockRejectedValueOnce({ data: { code: 'VALIDATION_FAILED', message: 'Không hợp lệ', details: [{ path: 'accountNumber', message: 'Kiểm tra số tài khoản' }] } })
    expect(await setup.runCheck({ bankCode: 'VCB', accountNumber: 'bad', accountHolder: 'NAME', vaNumber: null })).toBe(false)
    expect(setup.check.value).toBeNull()
    expect(setup.fieldErrors.value.accountNumber).toBe('Kiểm tra số tài khoản')
    expect(setup.busy.value).toBeNull()
  })
})

it('sends only the revision of the QR preview that was checked', async () => {
  api.mockResolvedValueOnce({ account: { id: 'a1' } }).mockResolvedValueOnce({ integrations: [] })
  const setup = usePaymentSetup({ storeId: 's1', orgId: 'o1' })
  await setup.load()
  expect(await setup.confirm()).toBe(false)
  setup.check.value = { ok: true, revision: 'scanned-revision', issues: [], warnings: [], preview: null }
  api.mockResolvedValueOnce({ id: 'a1', qrCheckedAt: 'now' })
  expect(await setup.confirm()).toBe(true)
  expect(api).toHaveBeenLastCalledWith('/api/stores/s1/payment-accounts/a1/confirm-qr', { method: 'POST', body: { revision: 'scanned-revision' } })
  expect(setup.check.value).toBeNull()
})

it('loads and toggles manual transfer', async () => {
  api.mockResolvedValueOnce({ account: { id: 'a1' }, manualTransferEnabled: false }).mockResolvedValueOnce({ integrations: [] })
  const setup = usePaymentSetup({ storeId: 's1', orgId: 'o1' })
  await setup.load()
  expect(setup.manualEnabled.value).toBe(false)
  api.mockResolvedValueOnce({ manualTransferEnabled: true })
  expect(await setup.setManual(true)).toBe(true)
  expect(api).toHaveBeenLastCalledWith('/api/stores/s1', { method: 'PATCH', body: { manualTransferEnabled: true } })
  expect(setup.manualEnabled.value).toBe(true)
})

it('turns manual transfer on locally once the QR check is confirmed', async () => {
  api.mockResolvedValueOnce({ account: { id: 'a1' }, manualTransferEnabled: false }).mockResolvedValueOnce({ integrations: [] })
  const setup = usePaymentSetup({ storeId: 's1', orgId: 'o1' })
  await setup.load()
  setup.check.value = { ok: true, revision: 'r1', issues: [], warnings: [], preview: null }
  api.mockResolvedValueOnce({ id: 'a1', qrCheckedAt: 'now' })
  expect(await setup.confirm()).toBe(true)
  expect(setup.manualEnabled.value).toBe(true)
})

describe('one-tap SePay start', () => {
  const live = { id: 'live', environment: 'live', hasSecret: false, accountIds: [] as string[] }

  it('creates the integration, saves a generated secret, links the account and exposes the secret once', async () => {
    api.mockResolvedValueOnce({ account: { id: 'a1' } }).mockResolvedValueOnce({ integrations: [] })
    const setup = usePaymentSetup({ storeId: 's1', orgId: 'o1' })
    await setup.load()
    api.mockResolvedValueOnce(live)
      .mockResolvedValueOnce({ ...live, hasSecret: true })
      .mockResolvedValueOnce({ ...live, hasSecret: true, accountIds: ['a1'] })
      .mockResolvedValueOnce({ account: { id: 'a1' } })
    expect(await setup.start()).toBe(true)
    const calls = api.mock.calls.slice(2)
    expect(calls.map(c => [c[1]?.method, c[0]])).toEqual([
      ['POST', '/api/organizations/o1/sepay-integrations'],
      ['PUT', '/api/organizations/o1/sepay-integrations/live/secret'],
      ['POST', '/api/organizations/o1/sepay-integrations/live/accounts'],
      [undefined, '/api/stores/s1/payment-accounts'],
    ])
    const sent = calls[1]![1].body.hmacSecret as string
    expect(sent).toMatch(/^[0-9a-f]{64}$/)
    expect(setup.generatedSecret.value).toBe(sent)
    expect(setup.busy.value).toBeNull()
  })

  it('reuses an integration that has no secret yet instead of creating another', async () => {
    api.mockResolvedValueOnce({ account: { id: 'a1' } }).mockResolvedValueOnce({ integrations: [live] })
    const setup = usePaymentSetup({ storeId: 's1', orgId: 'o1' })
    await setup.load()
    api.mockResolvedValueOnce({ ...live, hasSecret: true, accountIds: ['a1'] })
    expect(await setup.start()).toBe(true)
    expect(api.mock.calls.slice(2).map(c => [c[1]?.method, c[0]])).toEqual([['PUT', '/api/organizations/o1/sepay-integrations/live/secret']])
  })

  it('does not expose a secret when saving it failed', async () => {
    api.mockResolvedValueOnce({ account: { id: 'a1' } }).mockResolvedValueOnce({ integrations: [live] })
    const setup = usePaymentSetup({ storeId: 's1', orgId: 'o1' })
    await setup.load()
    api.mockRejectedValueOnce({ data: { code: 'STATUS_CONFLICT', message: 'Lỗi' } })
    expect(await setup.start()).toBe(false)
    expect(setup.generatedSecret.value).toBeNull()
  })

  it('replaces the secret on regenerate and drops it once bank transfer is activated', async () => {
    api.mockResolvedValueOnce({ account: { id: 'a1' } }).mockResolvedValueOnce({ integrations: [{ ...live, hasSecret: true, accountIds: ['a1'] }] })
    const setup = usePaymentSetup({ storeId: 's1', orgId: 'o1' })
    await setup.load()
    api.mockResolvedValueOnce({ ...live, hasSecret: true, accountIds: ['a1'] })
    expect(await setup.regenerateSecret()).toBe(true)
    const first = setup.generatedSecret.value
    expect(first).toMatch(/^[0-9a-f]{64}$/)

    api.mockResolvedValueOnce({ ...live, hasSecret: true, accountIds: ['a1'], status: 'ACTIVE' }).mockResolvedValueOnce({ account: { id: 'a1' } })
    expect(await setup.activate()).toBe(true)
    expect(setup.generatedSecret.value).toBeNull()
  })
})

it('ignores a delayed response from an older store load', async () => {
  let resolveOld!: (value: unknown) => void
  const old = new Promise(resolve => { resolveOld = resolve })
  api.mockReturnValueOnce(old).mockResolvedValueOnce({ integrations: [] }).mockResolvedValueOnce({ account: { id: 'new' } }).mockResolvedValueOnce({ integrations: [] })
  const storeId = ref('old')
  const setup = usePaymentSetup({ storeId, orgId: 'o1' })
  const first = setup.load()
  storeId.value = 'new'
  await setup.load()
  resolveOld({ account: { id: 'old' } })
  await first
  expect(setup.account.value?.id).toBe('new')
})
