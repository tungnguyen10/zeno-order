import { mountSuspended } from '@nuxt/test-utils/runtime'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h } from 'vue'
import { usePrinter } from '~/composables/usePrinter'
import type { CupLabelOrder } from '#shared/cup-labels'
import type { TicketOrder } from '#shared/kitchen-ticket'

const order: TicketOrder = {
  publicCode: 'A1B2C3',
  fulfillmentType: 'PICKUP',
  createdAt: '2026-11-18T05:00:00Z',
  items: [{ name: 'Trà sữa', qty: 1, options: [] }],
}

async function mountPrinter() {
  let printer!: ReturnType<typeof usePrinter>
  const wrapper = await mountSuspended(defineComponent({ setup() { printer = usePrinter(); return () => h('div') } }))
  return { printer, wrapper }
}

beforeEach(() => {
  localStorage.clear()
  clearNuxtState()
})

describe('usePrinter', () => {
  it('writes ESC/POS bytes to a connected Bluetooth printer', async () => {
    const { printer, wrapper } = await mountPrinter()
    const write = vi.fn().mockResolvedValue(undefined)
    printer.setMethod('bluetooth')
    printer.connection.value = { name: 'Máy in', write, disconnect: vi.fn() }

    expect(await printer.print(order)).toBe(true)
    expect(write).toHaveBeenCalledTimes(1)
    const bytes = write.mock.calls[0]![0] as Uint8Array
    expect(Array.from(bytes.subarray(0, 2))).toEqual([0x1b, 0x40])
    wrapper.unmount()
  })

  it('reports failure when the Bluetooth method has no connection', async () => {
    const { printer, wrapper } = await mountPrinter()
    printer.setMethod('bluetooth')
    expect(await printer.print(order)).toBe(false)
    wrapper.unmount()
  })

  it('persists the method and auto-print preferences', async () => {
    const { printer, wrapper } = await mountPrinter()
    printer.setMethod('bluetooth')
    printer.setAutoPrint(true)
    expect(localStorage.getItem('zeno:printer-method')).toBe('bluetooth')
    expect(localStorage.getItem('zeno:printer-autoprint')).toBe('on')
    wrapper.unmount()
  })

  it('defaults to 80mm and persists the chosen paper width', async () => {
    const { printer, wrapper } = await mountPrinter()
    expect(printer.paperWidth.value).toBe('80')
    printer.setPaperWidth('58')
    expect(localStorage.getItem('zeno:printer-width')).toBe('58')
    wrapper.unmount()
  })

  it('encodes a narrower ESC/POS ticket at 58mm than at 80mm', async () => {
    const { printer, wrapper } = await mountPrinter()
    const write = vi.fn().mockResolvedValue(undefined)
    printer.setMethod('bluetooth')
    printer.connection.value = { name: 'P', write, disconnect: vi.fn() }

    printer.setPaperWidth('80')
    await printer.print(order)
    const wide = (write.mock.calls[0]![0] as Uint8Array).length
    printer.setPaperWidth('58')
    await printer.print(order)
    const narrow = (write.mock.calls[1]![0] as Uint8Array).length
    expect(wide).toBeGreaterThan(narrow)
    wrapper.unmount()
  })
})

describe('usePrinter cup labels', () => {
  const labelOrder: CupLabelOrder = {
    orderNumber: 'Q7-261216-0042',
    dailyNumber: 42,
    fulfillmentType: 'PICKUP',
    createdAt: '2026-12-16T03:05:00Z',
    items: [{ id: 'a', position: 0, qty: 3, name: 'Trà đào', options: [] }],
  }
  const cuts = (bytes: Uint8Array) => [...bytes].filter((byte, i) => byte === 0x1d && bytes[i + 1] === 0x56).length

  it('starts with auto-printing labels and cutting both off, and remembers them per device', async () => {
    const { printer, wrapper } = await mountPrinter()
    expect([printer.autoPrintLabels.value, printer.labelCut.value]).toEqual([false, false])
    printer.setAutoPrintLabels(true)
    printer.setLabelCut(true)
    expect(localStorage.getItem('zeno:printer-autolabels')).toBe('on')
    expect(localStorage.getItem('zeno:printer-label-cut')).toBe('on')
    wrapper.unmount()
    clearNuxtState()
    const again = await mountPrinter()
    expect([again.printer.autoPrintLabels.value, again.printer.labelCut.value]).toEqual([true, true])
    again.wrapper.unmount()
  })

  it('sends every label in one Bluetooth write, cutting between labels only when asked', async () => {
    const { printer, wrapper } = await mountPrinter()
    const write = vi.fn().mockResolvedValue(undefined)
    printer.setMethod('bluetooth')
    printer.connection.value = { name: 'P', write, disconnect: vi.fn() }
    expect(await printer.printLabels(labelOrder)).toBe(true)
    printer.setLabelCut(true)
    expect(await printer.printLabels(labelOrder, { cupNos: [2] })).toBe(true)
    expect(write).toHaveBeenCalledTimes(2)
    expect(cuts(write.mock.calls[0]![0] as Uint8Array)).toBe(0)
    expect(cuts(write.mock.calls[1]![0] as Uint8Array)).toBe(1)
    wrapper.unmount()
  })

  it('reports failure without a Bluetooth printer, after a dropped connection, or with nothing to print', async () => {
    const { printer, wrapper } = await mountPrinter()
    printer.setMethod('bluetooth')
    expect(await printer.printLabels(labelOrder)).toBe(false)
    printer.connection.value = { name: 'P', write: vi.fn().mockRejectedValue(new Error('gone')), disconnect: vi.fn() }
    expect(await printer.printLabels(labelOrder)).toBe(false)
    expect(printer.connection.value).toBeNull()
    printer.setMethod('browser')
    expect(await printer.printLabels(labelOrder, { cupNos: [] })).toBe(false)
    wrapper.unmount()
  })
})
