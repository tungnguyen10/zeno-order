import { mockNuxtImport, renderSuspended } from '@nuxt/test-utils/runtime'
import { fireEvent, screen, waitFor } from '@testing-library/vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ProductDTO } from '#shared/types/catalog'
import AvailabilitySheet from '~/components/app/AvailabilitySheet.vue'

const { api, toast } = vi.hoisted(() => ({ api: vi.fn(), toast: vi.fn() }))
mockNuxtImport('useApi', () => () => api)
mockNuxtImport('useToast', () => () => ({ add: toast }))
const global = { stubs: { ZSheet: { props: ['open', 'title'], template: '<div v-if="open"><slot /><slot name="footer" /></div>' } } }

const product = (id: string, name: string, over: Partial<ProductDTO> = {}): ProductDTO => ({
  id, categoryId: null, name, description: null, basePriceVnd: 20_000, isAvailable: true, active: true, position: 0, imageUrl: null, optionGroups: [], ...over,
})
const catalog = [product('p1', 'Cà phê sữa'), product('p2', 'Trà đào', { isAvailable: false }), product('p3', 'Bánh mì'), product('p4', 'Món đã ẩn', { active: false })]

async function openSheet() {
  const view = await renderSuspended(AvailabilitySheet, { props: { open: false, storeId: 's1' }, global })
  await view.rerender({ open: true })
  await screen.findByRole('list', { name: 'Danh sách món' })
  return view
}

beforeEach(() => {
  api.mockReset()
  toast.mockReset()
  api.mockResolvedValue({ products: catalog })
})

describe('AvailabilitySheet', () => {
  it('loads the menu when opened, hides inactive items and flags sold-out ones', async () => {
    await openSheet()
    expect(api).toHaveBeenCalledWith('/api/stores/s1/products')
    expect(screen.getAllByRole('switch')).toHaveLength(3)
    expect(screen.queryByText('Món đã ẩn')).toBeNull()
    expect(screen.getByText('Hết')).toBeTruthy()
    expect((screen.getByRole('switch', { name: /Trà đào/ }) as HTMLElement).getAttribute('aria-checked')).toBe('false')
  })

  it('searches without caring about accents or case', async () => {
    await openSheet()
    await fireEvent.update(screen.getByLabelText('Tìm món'), 'CA PHE')
    expect(screen.getAllByRole('switch')).toHaveLength(1)
    expect(screen.getByRole('switch', { name: /Cà phê sữa/ })).toBeTruthy()
    await fireEvent.update(screen.getByLabelText('Tìm món'), 'xyz')
    expect(screen.getByText('Không có món nào khớp.')).toBeTruthy()
  })

  it('marks an item sold out at once and sends only the availability flag', async () => {
    await openSheet()
    api.mockResolvedValueOnce({})
    await fireEvent.click(screen.getByRole('switch', { name: /Cà phê sữa/ }))
    await waitFor(() => expect(screen.getByRole('switch', { name: /Cà phê sữa/ }).getAttribute('aria-checked')).toBe('false'))
    expect(api).toHaveBeenLastCalledWith('/api/stores/s1/products/p1/availability', { method: 'PATCH', body: { isAvailable: false } })
    expect(screen.getAllByText('Hết')).toHaveLength(2)
  })

  it('puts the switch back and tells the staff when the server refuses', async () => {
    await openSheet()
    api.mockRejectedValueOnce(Object.assign(new Error('x'), { data: { code: 'FORBIDDEN', message: 'Không có quyền' } }))
    await fireEvent.click(screen.getByRole('switch', { name: /Bánh mì/ }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ color: 'error', title: 'Chưa đổi được "Bánh mì"', description: 'Không có quyền' })))
    expect(screen.getByRole('switch', { name: /Bánh mì/ }).getAttribute('aria-checked')).toBe('true')
    expect(screen.queryAllByText('Hết')).toHaveLength(1)
  })

  it('shows an error with a retry when the menu cannot be loaded', async () => {
    api.mockReset()
    api.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ products: catalog })
    const view = await renderSuspended(AvailabilitySheet, { props: { open: false, storeId: 's1' }, global })
    await view.rerender({ open: true })
    await fireEvent.click(await screen.findByRole('button', { name: 'Thử lại' }))
    await screen.findByRole('list', { name: 'Danh sách món' })
    expect(screen.getAllByRole('switch')).toHaveLength(3)
  })
})
