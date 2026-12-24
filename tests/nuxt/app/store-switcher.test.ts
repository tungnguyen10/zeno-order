import { mountSuspended } from '@nuxt/test-utils/runtime'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import AppStoreSwitcher from '~/components/app/StoreSwitcher.vue'
import ZSelect from '~/components/z/Select.vue'

const store = (id: string, name: string, code: string | null = null) => ({ id, orgId: 'o1', name, slug: id, code, role: 'OWNER' as const, isAcceptingOrders: true })

// happy-dom has no window.confirm.
beforeEach(() => {
  Object.defineProperty(window, 'confirm', { value: () => true, configurable: true, writable: true })
})

afterEach(() => {
  vi.restoreAllMocks()
  useState('unsaved-changes').value = false
})

describe('AppStoreSwitcher', () => {
  it('keeps the current store when the user refuses to discard unsaved changes', async () => {
    useState('me').value = { user: { id: 'u', email: 'a@b.vn', displayName: 'A' }, organizations: [], stores: [store('a', 'Quán A'), store('b', 'Quán B')] }
    useCookie('zeno_active_store').value = 'a'
    useState('unsaved-changes').value = true
    vi.spyOn(window, 'confirm').mockReturnValue(false)

    const wrapper = await mountSuspended(AppStoreSwitcher)
    wrapper.findComponent(ZSelect).vm.$emit('update:modelValue', 'b')
    await nextTick()

    expect(window.confirm).toHaveBeenCalled()
    expect(useActiveStore().activeStore.value?.id).toBe('a')
  })

  it('switches immediately when nothing is unsaved', async () => {
    useState('me').value = { user: { id: 'u', email: 'a@b.vn', displayName: 'A' }, organizations: [], stores: [store('a', 'Quán A'), store('b', 'Quán B')] }
    useCookie('zeno_active_store').value = 'a'
    const confirm = vi.spyOn(window, 'confirm')

    const wrapper = await mountSuspended(AppStoreSwitcher)
    wrapper.findComponent(ZSelect).vm.$emit('update:modelValue', 'b')
    await nextTick()

    expect(confirm).not.toHaveBeenCalled()
    expect(useActiveStore().activeStore.value?.id).toBe('b')
  })

  it('shows the store code before the name, and only the name when there is none', async () => {
    useState('me').value = { user: { id: 'u', email: 'a@b.vn', displayName: 'A' }, organizations: [], stores: [store('a', 'Quán Quận 7', 'Q7'), store('b', 'Quán Mới')] }
    useCookie('zeno_active_store').value = 'a'
    const wrapper = await mountSuspended(AppStoreSwitcher)
    expect(wrapper.findComponent(ZSelect).props('items')).toEqual([
      { label: 'Q7 · Quán Quận 7', value: 'a' },
      { label: 'Quán Mới', value: 'b' },
    ])
    expect(wrapper.find('[data-testid="active-store-name"]').text()).toBe('Quán Quận 7')

    useState('me').value = { user: { id: 'u', email: 'a@b.vn', displayName: 'A' }, organizations: [], stores: [store('a', 'Quán Quận 7', 'Q7')] }
    const single = await mountSuspended(AppStoreSwitcher)
    expect(single.find('[data-testid="active-store-code"]').text()).toBe('Q7')
    expect(single.find('[data-testid="active-store-name"]').text()).toBe('Quán Quận 7')

    useState('me').value = { user: { id: 'u', email: 'a@b.vn', displayName: 'A' }, organizations: [], stores: [store('b', 'Quán Mới')] }
    useCookie('zeno_active_store').value = 'b'
    const uncoded = await mountSuspended(AppStoreSwitcher)
    expect(uncoded.find('[data-testid="active-store-code"]').exists()).toBe(false)
  })
})
