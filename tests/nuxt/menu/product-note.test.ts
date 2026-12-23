import { mountSuspended } from '@nuxt/test-utils/runtime'
import { describe, expect, it } from 'vitest'
import ProductSheet from '~/components/menu/ProductSheet.vue'
import { CHECKOUT_LIMITS } from '#shared/schemas/checkout'
import type { PublicProduct } from '#shared/types/catalog'

const product: PublicProduct = {
  id: 'tea', categoryId: null, name: 'Trà', description: null,
  basePriceVnd: 35000, isAvailable: true, imageUrl: null, optionGroups: [],
}
const sheetStub = { template: '<div><slot /><slot name="footer" /></div>' }

async function mountSheet() {
  return mountSuspended(ProductSheet, {
    props: { open: true, product, canOrder: true },
    global: { stubs: { ZSheet: sheetStub } },
  })
}

async function openNote(wrapper: Awaited<ReturnType<typeof mountSheet>>) {
  await wrapper.findAll('button').find(button => button.text().includes('Thêm ghi chú'))!.trigger('click')
  return wrapper.get('textarea')
}

describe('product item note', () => {
  it('limits the optional note and emits it trimmed with the existing selection', async () => {
    const wrapper = await mountSheet()
    const input = await openNote(wrapper)
    expect(input.attributes('maxlength')).toBe(String(CHECKOUT_LIMITS.maxNote))
    await input.setValue('  Ít đá, không đường  ')
    const add = wrapper.findAll('button').find(button => button.text().startsWith('Thêm •'))!
    await add.trigger('click')
    expect(wrapper.emitted('add')?.[0]).toEqual([{ valueIds: [], quantity: 1, note: 'Ít đá, không đường' }])
    wrapper.unmount()
  })

  it('clears and folds the note when reopening or choosing a different product', async () => {
    const wrapper = await mountSheet()
    await (await openNote(wrapper)).setValue('first note')
    await wrapper.setProps({ open: false })
    await wrapper.setProps({ open: true })
    expect(wrapper.find('textarea').exists()).toBe(false)
    await (await openNote(wrapper)).setValue('second note')
    await wrapper.setProps({ product: { ...product, id: 'coffee', name: 'Cà phê' } })
    expect(wrapper.find('textarea').exists()).toBe(false)
    wrapper.unmount()
  })
})

describe('product sheet layout', () => {
  const tea: PublicProduct = {
    ...product,
    optionGroups: [
      { id: 'size', name: 'Size', required: true, minSelect: 1, maxSelect: 1, values: [{ id: 'm', name: 'M', priceDeltaVnd: 0 }, { id: 'l', name: 'L', priceDeltaVnd: 6000 }] },
      { id: 'top', name: 'Topping', required: false, minSelect: 0, maxSelect: 2, values: [{ id: 'tc', name: 'Trân châu đen', priceDeltaVnd: 5000 }] },
    ],
  }

  it('shows short single-choice options as chips that still work as radios', async () => {
    const wrapper = await mountSuspended(ProductSheet, { props: { open: true, product: tea, canOrder: true }, global: { stubs: { ZSheet: sheetStub } } })
    const chips = wrapper.findAll('[data-testid="option-chips"]')
    expect(chips).toHaveLength(1)
    expect(chips[0]!.findAll('input[type="radio"]')).toHaveLength(2)
    expect(wrapper.findAll('input[type="checkbox"]')).toHaveLength(1)
    await chips[0]!.findAll('input[type="radio"]')[1]!.setValue(true)
    const add = wrapper.findAll('button').find(button => button.text().startsWith('Thêm •'))!
    expect(add.text()).toContain('41.000đ')
    wrapper.unmount()
  })

  it('keeps the note behind a button until the guest asks for it', async () => {
    const wrapper = await mountSuspended(ProductSheet, { props: { open: true, product: tea, canOrder: true }, global: { stubs: { ZSheet: sheetStub } } })
    expect(wrapper.find('textarea').exists()).toBe(false)
    await wrapper.findAll('button').find(button => button.text().includes('Thêm ghi chú'))!.trigger('click')
    expect(wrapper.find('textarea').exists()).toBe(true)
    wrapper.unmount()
  })
})
